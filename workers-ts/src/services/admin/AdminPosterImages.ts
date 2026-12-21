import { createHmac } from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemAttachment, systemConfig, systemGroup, systemGroupData, systemLog } from '@/models/schema';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { parseCanonicalAttachmentId } from '@/services/system/AttachmentService';
import { configuredTemplates, SPREAD_POSTER_TEMPLATE_LIMIT, verifySpreadPosterTemplates } from '@/services/user/UserSpreadPosterDataService';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { groupHistoryDefinition } from './AdminGroupHistory';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { hasAdminPermission } from './AdminPermissionService';
import { pcBannerImage } from './AdminPcBannerInput';

export type PosterOperation = 'create' | 'update' | 'status' | 'delete';
const name = 'routine_spread_banner', grant = 'poster_images.manage', logType = 'poster_images';
const invalid = () => new ValidateException('分销海报参数无效');
const missing = () => new NotFoundException('分销海报或配置组不存在');
const conflict = () => new HttpApiException('海报配置或请求已变化，请重新核对', 409, 409);
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && ['group_definition.view', 'distribution.view', 'config.manage']
    .some(key => !hasAdminPermission(live.keys, key)))) throw new AuthException('无权管理分销海报', ApiErrorCode.ERR_AUTH);
}
function integer(raw: unknown, min: number, max = 2147483647) {
  if ((typeof raw !== 'number' && typeof raw !== 'string') || !/^(0|[1-9]\d{0,9})$/.test(String(raw))
    || Number(raw) < min || Number(raw) > max) throw invalid();
  return Number(raw);
}
function unpack(raw: string | null) {
  if (!raw) throw conflict();
  const record = parseLevelActivationJson(raw) as Record<string, unknown>;
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw conflict();
  const wrapper = record.pic && typeof record.pic === 'object' && !Array.isArray(record.pic)
    ? record.pic as Record<string, unknown> : undefined;
  const pic = wrapper ? wrapper.value : record.pic;
  if (typeof pic !== 'string' || !pic || /[?#]/u.test(pic)) throw conflict();
  return { record, wrapper, pic: pcBannerImage(pic) };
}

async function snapshot(db: DbClient, gid: number) {
  // Match the consumer's platform-only precedence, including sort/id tie breaking.
  const settings = await db.selectDistinctOn([systemConfig.menuName], { name: systemConfig.menuName,
    id: systemConfig.id, value: systemConfig.value, version: sql<string>`xmin::text` }).from(systemConfig)
    .where(and(eq(systemConfig.isStore, 0), inArray(systemConfig.menuName, ['spread_banner', 'site_url'])))
    .orderBy(systemConfig.menuName, desc(systemConfig.sort), desc(systemConfig.id));
  if (configuredTemplates(settings.find(row => row.name === 'spread_banner')?.value ?? '').length)
    throw new HttpApiException('系统配置 spread_banner 已接管分销海报，不能修改备用组', 409, 409);
  const groups = await db.select({ id: systemGroup.id, config: systemGroup.configName, version: sql<string>`xmin::text`,
    fields: sql<string | null>`case when octet_length(${systemGroup.fields}) <= 16384 then ${systemGroup.fields} end`,
  }).from(systemGroup).where(sql`lower(btrim(${systemGroup.configName})) = ${name}`).limit(2);
  const group = groups[0];
  if (groups.length !== 1 || group.config !== name || group.id !== gid) throw missing();
  groupHistoryDefinition(group.fields, 'poster');
  const [field] = parseLevelActivationJson(group.fields!) as { type: string }[];
  if (field.type !== 'upload') throw conflict();
  const rows = await db.select({ id: systemGroupData.id, sort: systemGroupData.sort, status: systemGroupData.status,
    addTime: systemGroupData.addTime, version: sql<string>`xmin::text`,
    value: sql<string | null>`case when octet_length(${systemGroupData.value}) <= 16384 then ${systemGroupData.value} end`,
  }).from(systemGroupData).where(eq(systemGroupData.gid, gid)).orderBy(systemGroupData.id).limit(101);
  if (rows.length > 100 || rows.some(row => row.id <= 0 || !row.value || ![0, 1].includes(row.status))) throw conflict();
  return { settings, group, rows, site: normalizeConfigScalar(settings.find(row => row.name === 'site_url')?.value) };
}

export class AdminPosterImages {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly key: string) {}

  private sign(value: unknown) {
    if (!this.key) throw conflict();
    return createHmac('sha256', this.key).update('admin.poster-images.v1\0').update(JSON.stringify(value)).digest('hex');
  }
  private revision(id: number, state: Awaited<ReturnType<typeof snapshot>>) {
    return this.sign([this.actor.id, this.actor.authVersion, this.actor.expiresAt, id, state]);
  }

  form(id: number, params: URLSearchParams) {
    const gid = integer(params.get('gid'), 1);
    if (params.size !== 1) throw invalid();
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, grant));
      const state = await snapshot(db, gid), row = state.rows.find(item => item.id === id);
      if (id && !row) throw missing();
      if (!id && state.rows.length >= 100) throw conflict();
      const pic = row ? unpack(row.value).pic : '';
      if (pic) await verifySpreadPosterTemplates(db, [pic], state.site);
      const revision = this.revision(id, state), request_id = crypto.randomUUID();
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { title: id ? '编辑分销海报' : '添加分销海报', gid, request_id, revision, status: true,
        action: 'setting/poster_data' + (id ? '/' + id : ''), method: id ? 'PUT' : 'POST', rules: [
          ...Object.entries({ gid, revision, request_id }).map(([field, value]) => ({ type: 'hidden', field, value })),
          { field: 'pic', type: 'input', title: '海报稳定地址', value: pic },
          { field: 'sort', type: 'inputNumber', title: '排序', value: row?.sort ?? 0, props: { min: 0 } },
          { field: 'status', type: 'radio', title: '状态', value: row?.status ?? 1,
            options: [{ value: 1, label: '显示' }, { value: 0, label: '隐藏' }] },
        ] };
    }).catch(adminAuthorityWriteError);
  }

  mutate(operation: PosterOperation, id: number, pathStatus: string | undefined, body: Record<string, unknown>) {
    const full = operation === 'create' || operation === 'update';
    const allowed = ['gid', 'revision', 'request_id', ...(full ? ['pic', 'sort', 'status'] : [])];
    if (Object.keys(body).some(k => !allowed.includes(k)) || typeof body.revision !== 'string'
      || !/^[a-f0-9]{64}$/.test(body.revision) || (operation === 'create' && id !== 0)) throw invalid();
    if (operation !== 'create') integer(id, 1);
    const gid = integer(body.gid, 1), requestId = normalizeOutRequestKey(body.request_id);
    const draft = full ? { pic: pcBannerImage(body.pic), sort: integer(body.sort, 0, 1000000) } : null;
    if (draft && /[?#]/u.test(draft.pic)) throw invalid();
    const status = operation === 'delete' ? null : integer(full ? body.status : pathStatus, 0, 1);
    const method = operation === 'create' ? 'POST' : operation === 'delete' ? 'DELETE' : 'PUT';
    const path = `/setting/poster_data/request/${requestId}`;
    const hash = this.sign([operation, id, gid, requestId, body.revision, draft, status]);
    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (db, live) => {
      authorize(live);
      // Cover inserts of a previously absent override as well as updates to an existing one.
      await db.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE MODE NOWAIT`);
      const [locked] = await db.select({ id: systemGroup.id }).from(systemGroup)
        .where(and(eq(systemGroup.id, gid), eq(systemGroup.configName, name))).for('share', { noWait: true });
      if (!locked) throw missing();
      await db.execute(sql`LOCK TABLE ONLY public.system_group_data IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      const before = await snapshot(db, gid);
      const prior = await db.select().from(systemLog).where(and(eq(systemLog.type, logType), eq(systemLog.path, path))).limit(2);
      if (prior.length) {
        const match = /^v1:([1-9]\d{0,9}):([a-f0-9]{64})$/u.exec(prior[0].action);
        if (prior.length !== 1 || !match || match[2] !== hash || prior[0].adminId !== live.id || prior[0].method !== method
          || prior[0].page !== name || (id && Number(match[1]) !== id)) throw conflict();
        await assertAdminLegacyProductReadDeadline(db, this.actor);
        return { id: Number(match[1]), request_id: requestId, replayed: true };
      }
      const row = before.rows.find(item => item.id === id);
      if (id && !row) throw missing();
      if (this.revision(id, before) !== body.revision) throw conflict();
      const active = before.rows.filter(item => item.status === 1 && item.id !== id).map(item => unpack(item.value).pic);
      if (status === 1) active.push(draft?.pic ?? unpack(row!.value).pic);
      if (active.length > SPREAD_POSTER_TEMPLATE_LIMIT) throw new ValidateException('显示的推广海报最多30张');
      const refs = [...new Set([...active, ...(draft ? [draft.pic] : [])])];
      const ids = refs.map(parseCanonicalAttachmentId).filter((v): v is number => v !== null);
      if (ids.length) await db.select({ id: systemAttachment.attId }).from(systemAttachment)
        .where(inArray(systemAttachment.attId, ids)).orderBy(systemAttachment.attId).for('share', { noWait: true });
      await verifySpreadPosterTemplates(db, active, before.site);
      if (draft && status === 0) await verifySpreadPosterTemplates(db, [draft.pic], before.site);
      const where = and(eq(systemGroupData.id, id), eq(systemGroupData.gid, gid));
      const returning = { id: systemGroupData.id };
      let changed: { id: number }[], value = row?.value;
      const addTime = row?.addTime ?? Math.floor(Date.now() / 1000);
      if (draft) {
        const old = row && unpack(row.value);
        value = JSON.stringify({ ...old?.record, pic: { ...old?.wrapper, type: 'upload', value: draft.pic } });
        const values = { value, sort: draft.sort, status: status! };
        changed = row ? await db.update(systemGroupData).set(values).where(where).returning(returning)
          : await db.insert(systemGroupData).values({ ...values, gid, addTime }).returning(returning);
      } else if (operation === 'status') {
        changed = await db.update(systemGroupData).set({ status: status! }).where(where).returning(returning);
      } else changed = await db.delete(systemGroupData).where(where).returning(returning);
      if (changed.length !== 1 || changed[0].id < 1 || (id && changed[0].id !== id)) throw conflict();
      const saved = changed[0].id;
      await recordLegacyMutation(db, { adminId: live.id, type: logType, path, page: name, method, action: `v1:${saved}:${hash}` });
      const after = await snapshot(db, gid), result = after.rows.find(entry => entry.id === saved);
      if (JSON.stringify(after.group) !== JSON.stringify(before.group) || JSON.stringify(after.settings) !== JSON.stringify(before.settings)
        || JSON.stringify(after.rows.filter(entry => entry.id !== saved)) !== JSON.stringify(before.rows.filter(entry => entry.id !== id))
        || (operation === 'delete' ? !!result : !result || result.value !== value || result.status !== status
          || result.addTime !== addTime || result.sort !== (draft?.sort ?? row?.sort))) throw conflict();
      // Also catch changes to attachment ownership inside an audit trigger.
      await verifySpreadPosterTemplates(db, after.rows.filter(item => item.status === 1).map(item => unpack(item.value).pic), after.site);
      if (draft && result?.status === 0) await verifySpreadPosterTemplates(db, [draft.pic], after.site);
      authorize(await loadAdminAuthorityLiveActor(db, this.actor, grant));
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { id: saved, request_id: requestId, replayed: false };
    });
  }
}
