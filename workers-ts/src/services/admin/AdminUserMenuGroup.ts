import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemAttachment, systemDise, systemGroup, systemGroupData as data, systemLog } from '@/models/schema';
import { publicProductPictures } from '@/services/activity/ProductAssetPolicy';
import { lockDiseCatalogForMutation } from '@/services/content/ThemeReadService';
import { flattenUserCenterGroup, legacyMenuType, projectUserCenterDesign, userCenterDesignCatalog,
  USER_CENTER_MAX_BYTES, USER_CENTER_MAX_ROWS } from '@/services/content/UserCenterDesignReadService';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { parseCanonicalAttachmentId } from '@/services/system/AttachmentService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { fabImage, fabLink } from './AdminFabSettingsInput';
import { groupHistoryDefinition } from './AdminGroupHistory';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { USER_CENTER_DESIGN_LOCK_NAMESPACE } from './AdminUserCenterDesignService';

type Fields = Record<string, unknown>;
export type MenuOperation = 'create' | 'update' | 'status' | 'delete';
const config = 'routine_my_menus', grant = 'user_menu_group.manage', logType = 'user_menu_group';
const invalid = () => new ValidateException('个人中心菜单参数无效');
const missing = () => new NotFoundException('个人中心菜单组或条目不存在');
const conflict = () => new HttpApiException('个人中心菜单版本或来源冲突，请在装修页核对', 409, 409);

function authorize(actor: AdminAuthorityLiveActor) {
  if (actor.divisionId !== 0 || (actor.level !== 0 && ['config.manage', 'group_definition.view', 'user_center_design.manage']
    .some(key => !hasAdminPermission(actor.keys, key)))) throw new AuthException('无权维护个人中心菜单', ApiErrorCode.ERR_AUTH);
}
function integer(value: unknown, min: number, max = 2147483647) {
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^(0|[1-9]\d{0,9})$/u.test(String(value))
    || Number(value) < min || Number(value) > max) throw invalid();
  return Number(value);
}
function object(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function item(input: Fields) {
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 64
    || /[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(input.name) || typeof input.pic !== 'string' || /[?#]/u.test(input.pic)) throw invalid();
  const pic = fabImage(input.pic), type = integer(input.type, 1, 2);
  const url = input.url === '/kefu/mobile_list' && type === 2 ? input.url : fabLink(input.url).value;
  if (type === 1 && legacyMenuType({ url: url.split('?')[0] }, []) === 2) throw invalid();
  return { name: input.name.trim(), pic, url, type };
}
function unpack(raw: string | null) {
  if (!raw || raw.length > 16384) throw conflict();
  const original = parseLevelActivationJson(raw);
  if (!object(original)) throw conflict();
  const flat = flattenUserCenterGroup(original);
  const pic = Array.isArray(flat.pic) && flat.pic.length === 1 ? flat.pic[0] : flat.pic;
  return { original, fields: item({ ...flat, pic, type: legacyMenuType(flat, []) }) };
}
async function image(db: DbClient, pic: string, lock = false) {
  const id = parseCanonicalAttachmentId(pic);
  if (lock && id) await db.select({ id: systemAttachment.attId }).from(systemAttachment)
    .where(eq(systemAttachment.attId, id)).for('share', { noWait: true });
  const [ref] = await publicProductPictures(db, [{ image: pic, type: 0, relationId: 0 }]);
  if (!pic || ref !== pic) throw conflict();
}
type Catalog = Awaited<ReturnType<typeof userCenterDesignCatalog>>;
async function snapshot(db: DbClient, gid: number) {
  const catalog = await userCenterDesignCatalog(db);
  const group = catalog.groups.find(g => g.id === gid && g.configName === config);
  if (!group) throw missing();
  const { fieldTypes } = groupHistoryDefinition(group.fields, 'usermenu');
  if (fieldTypes.get('pic') !== 'upload' || fieldTypes.get('name') !== 'input' || fieldTypes.get('url') !== 'input'
    || (fieldTypes.has('type') && !['select', 'radio', 'input', 'number'].includes(fieldTypes.get('type')!))) throw conflict();
  const projection = await projectUserCenterDesign(db, catalog);
  const { snapshot: design } = projection;
  if (!design.value || !design.editable || design.issues.some(issue =>
    /^user_center_(menu|merMenu)_group_disagreement$/u.test(issue))) throw conflict();
  const rows = catalog.data.filter(row => row.gid === gid);
  if (rows.some(row => row.id <= 0 || !row.value || row.value.length > 16384)) throw conflict();
  return { catalog, rows, fieldTypes, projection };
}
type State = Awaited<ReturnType<typeof snapshot>>;

// A missing list already uses the live group. For an explicit editor list, preserve
// extensions by source row ID and change only this module, in group display order.
async function syncEditor(db: DbClient, before: State, gid: number, saved: number, type: number) {
  const module = type === 2 ? 'merMenu' : 'menu';
  const { source, sources } = before.projection;
  const block = source?.[module];
  const old = before.catalog.member[0];
  if (!old || !object(block) || !Object.hasOwn(block, 'list')) return old;
  const originals = new Map<number, Fields>();
  for (const entry of sources.values()) if (entry.module === module && entry.groupRow)
    originals.set(entry.groupRow.id, entry.original);
  const list: Fields[] = [];
  const after = await userCenterDesignCatalog(db);
  for (const row of after.data) {
    if (row.gid !== gid || row.status !== 1) continue;
    const prior = originals.get(row.id);
    if (row.id === saved) list.push({ ...prior, ...unpack(row.value).fields });
    else if (prior) list.push(prior);
  }
  const value = JSON.stringify({ ...source, [module]: { ...block, list } });
  if (value === old.value) return old;
  if (Buffer.byteLength(value) > USER_CENTER_MAX_BYTES) throw conflict();
  const version = crypto.randomUUID(), updateTime = Math.max(old.updateTime + 1, Math.floor(Date.now() / 1000));
  const changed = await db.update(systemDise).set({ value, version, updateTime })
    .where(eq(systemDise.id, old.id)).returning({ id: systemDise.id });
  if (changed.length !== 1 || changed[0].id !== old.id) throw conflict();
  return { ...old, version, updateTime, value, valueBytes: Buffer.byteLength(value) };
}
function verifyOtherRows(before: Catalog, after: Catalog, saved: number, expected: Catalog['member'][number] | undefined) {
  const untouched = (catalog: Catalog) => [catalog.groups, catalog.data.filter(row => row.id !== saved)];
  if (JSON.stringify(untouched(before)) !== JSON.stringify(untouched(after)) || after.member.length !== before.member.length)
    throw conflict();
  if (expected) {
    const row = after.member[0];
    if (!row || JSON.stringify({ ...row, xmin: expected.xmin }) !== JSON.stringify(expected)) throw conflict();
  }
}

export class AdminUserMenuGroup {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly key: string) {}
  private sign(value: unknown) {
    if (!this.key) throw conflict();
    return createHmac('sha256', this.key).update('admin.user-menu-group.v1\0').update(JSON.stringify(value)).digest('hex');
  }
  private revision(id: number, state: State) {
    return this.sign([this.actor.id, this.actor.authVersion, this.actor.expiresAt, id, state.catalog.revision]);
  }
  form(id: number, params: URLSearchParams) {
    if (params.size !== 1) throw invalid();
    const gid = integer(params.get('gid'), 1);
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, grant));
      const state = await snapshot(db, gid), row = state.rows.find(item => item.id === id);
      if (id && !row) throw missing();
      if (!id && state.rows.length >= USER_CENTER_MAX_ROWS) throw conflict();
      const fields = row && unpack(row.value).fields;
      if (fields) await image(db, fields.pic);
      const revision = this.revision(id, state), request_id = crypto.randomUUID();
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { title: id ? '编辑个人中心菜单' : '添加个人中心菜单', gid, request_id, revision, status: true,
        source: 'system_group_data', config_name: config, action: 'setting/usermenu_data' + (id ? '/' + id : ''),
        method: id ? 'PUT' : 'POST', rules: [
          ...Object.entries({ gid, revision, request_id, type: fields?.type ?? 1 })
            .map(([field, value]) => ({ type: 'hidden', field, value })),
          { type: 'input', field: 'name', title: '菜单名称', value: fields?.name ?? '', props: { maxlength: 64 } },
          { type: 'upload', field: 'pic', title: '菜单图标', value: fields?.pic ?? '', props: { limit: 1 } },
          { type: 'input', field: 'url', title: '跳转链接', value: fields?.url ?? '', props: { readonly: fields?.type === 2 } },
          { type: 'inputNumber', field: 'sort', title: '排序', value: row?.sort ?? 0, props: { min: 0, max: 1000000 } },
          { type: 'radio', field: 'status', title: '状态', value: row?.status ?? 0, props: { disabled: fields?.type === 2 },
            options: [{ value: 1, label: '显示' }, { value: 0, label: '隐藏' }] },
        ] };
    }).catch(adminAuthorityWriteError);
  }

  mutate(operation: MenuOperation, id: number, pathStatus: string | undefined, body: Fields) {
    const full = operation === 'create' || operation === 'update';
    const keys = ['gid', 'revision', 'request_id', ...(full ? ['name', 'pic', 'url', 'type', 'sort', 'status'] : [])];
    if (Object.keys(body).some(key => !keys.includes(key)) || typeof body.revision !== 'string'
      || !/^[0-9a-f]{64}$/u.test(body.revision) || (operation === 'create' && id !== 0)) throw invalid();
    if (operation !== 'create') integer(id, 1);
    const gid = integer(body.gid, 1), requestId = normalizeOutRequestKey(body.request_id);
    const draft = full ? item(body) : null;
    const sort = full ? integer(body.sort, 0, 1000000) : undefined;
    const status = operation === 'delete' ? null : integer(full ? body.status : pathStatus, 0, 1);
    const method = operation === 'create' ? 'POST' : operation === 'delete' ? 'DELETE' : 'PUT';
    const path = '/setting/usermenu_data/request/' + requestId;
    const digest = this.sign([operation, id, gid, requestId, body.revision, draft, sort, status]);
    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (db, live) => {
      authorize(live);
      await db.execute(sql`SELECT pg_advisory_xact_lock(${USER_CENTER_DESIGN_LOCK_NAMESPACE},0)`);
      await lockDiseCatalogForMutation(db);
      const [locked] = await db.select({ id: systemGroup.id }).from(systemGroup)
        .where(and(eq(systemGroup.id, gid), eq(systemGroup.configName, config))).for('share', { noWait: true });
      if (!locked) throw missing();
      await db.execute(sql`LOCK TABLE ONLY public.system_group_data IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      const prior = await db.select().from(systemLog).where(and(eq(systemLog.type, logType), eq(systemLog.path, path))).limit(2);
      if (prior.length) {
        const match = /^v1:([1-9]\d{0,9}):([a-f0-9]{64})$/u.exec(prior[0].action);
        if (prior.length !== 1 || !match || match[2] !== digest || prior[0].adminId !== live.id || prior[0].method !== method
          || prior[0].page !== config || (id && Number(match[1]) !== id)) throw conflict();
        await assertAdminLegacyProductReadDeadline(db, this.actor);
        return { id: Number(match[1]), request_id: requestId, replayed: true };
      }
      const before = await snapshot(db, gid), row = before.rows.find(entry => entry.id === id);
      if (id && !row) throw missing();
      if (this.revision(id, before) !== body.revision || (!row && before.rows.length >= USER_CENTER_MAX_ROWS)) throw conflict();
      const old = row && unpack(row.value);
      // Removing an explicit editor entry must not silently discard private extensions.
      if (row?.status === 1 && status !== 1) {
        const src = [...before.projection.sources.values()].find(entry => entry.groupRow?.id === id);
        const block = src && before.projection.source?.[src.module];
        if (src && object(block) && Object.hasOwn(block, 'list')
          && Object.keys(src.original).some(key => !['name', 'url', 'pic', 'type', 'sourceId'].includes(key))) throw conflict();
      }
      const type = old?.fields.type ?? 1;
      // The design editor permits changing merchant names and icons but preserves
      // each existing privileged link and the set of merchant entry points.
      if ((draft && draft.type !== type) || (type === 2 && (!draft || draft.url !== old?.fields.url || status !== row?.status)))
        throw invalid();
      const fields = draft ?? old?.fields;
      if (!fields) throw invalid();
      if (operation !== 'delete') await image(db, fields.pic, true);
      const where = and(eq(data.gid, gid), eq(data.id, id));
      const addTime = row?.addTime ?? Math.floor(Date.now() / 1000);
      let changed: { id: number }[], value = row?.value;
      if (draft) {
        const obj = old?.original ?? {};
        for (const [key, next] of Object.entries(draft)) {
          const oldValue = obj[key];
          if (key === 'type' && !before.fieldTypes.has(key) && oldValue === undefined) continue;
          obj[key] = { ...(object(oldValue) ? oldValue : {}), type: before.fieldTypes.get(key) ?? 'radio', value: next };
        }
        value = JSON.stringify(obj);
        const record = { value, sort: sort!, status: status! };
        changed = row ? await db.update(data).set(record).where(where).returning({ id: data.id })
          : await db.insert(data).values({ ...record, gid, addTime }).returning({ id: data.id });
      } else if (operation === 'status') {
        changed = await db.update(data).set({ status: status! }).where(where).returning({ id: data.id });
      } else changed = await db.delete(data).where(where).returning({ id: data.id });
      if (changed.length !== 1 || changed[0].id < 1 || (id && changed[0].id !== id)) throw conflict();
      const saved = changed[0].id;
      const expected = await syncEditor(db, before, gid, saved, type);
      await recordLegacyMutation(db, { adminId: live.id, type: logType, path, page: config, method, action: `v1:${saved}:${digest}` });
      const after = await snapshot(db, gid), result = after.rows.find(entry => entry.id === saved);
      verifyOtherRows(before.catalog, after.catalog, saved, expected);
      if (operation === 'delete' ? !!result : !result || result.value !== value || result.addTime !== addTime
        || result.sort !== (sort ?? row?.sort) || result.status !== status) throw conflict();
      if (result) await image(db, fields.pic);
      authorize(await loadAdminAuthorityLiveActor(db, this.actor, grant));
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { id: saved, request_id: requestId, replayed: false };
    });
  }
}
