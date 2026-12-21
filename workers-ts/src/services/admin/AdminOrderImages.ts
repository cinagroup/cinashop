import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemAttachment, systemGroup, systemGroupData, systemLog } from '@/models/schema';
import { publicProductPictures } from '@/services/activity/ProductAssetPolicy';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { parseCanonicalAttachmentId } from '@/services/system/AttachmentService';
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

export type ImageOperation = 'create' | 'update' | 'delete' | 'status';
const name = 'order_details_images', grant = 'order_images.manage', logType = 'order_images';
const invalid = () => new ValidateException('订单图片参数无效');
const conflict = () => new HttpApiException('订单图片或组定义已变化，请重新读取并核对', 409, 409);
const missing = () => new NotFoundException('订单图片或配置组不存在');
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && ['group_definition.view', 'order.view', 'config.manage']
    .some(key => !hasAdminPermission(live.keys, key)))) throw new AuthException('无权维护订单图片', ApiErrorCode.ERR_AUTH);
}
function integer(value: unknown, min: number, max = 2147483647) {
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^(?:0|[1-9]\d{0,9})$/.test(String(value))
    || Number(value) < min || Number(value) > max) throw invalid();
  return Number(value);
}
function orderStatus(value: unknown) {
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^(?:0|-?[1-9]\d{0,2})$/.test(String(value))) throw invalid();
  return String(value);
}
function picture(value: unknown) {
  const pic = pcBannerImage(value);
  // New writes only accept public static paths or stable platform attachment references.
  if (!pic || /[?#]/.test(pic) || (pic.startsWith('/api/') && !parseCanonicalAttachmentId(pic))) throw invalid();
  return pic;
}
async function verifyPicture(db: DbClient, image: string, lock: boolean) {
  const id = parseCanonicalAttachmentId(image);
  if (id && lock) await db.select({ id: systemAttachment.attId }).from(systemAttachment)
    .where(eq(systemAttachment.attId, id)).for('share', { noWait: true });
  const [verified] = await publicProductPictures(db, [{ type: 0, relationId: 0, image }]);
  if (verified !== image) throw new ValidateException('订单图片不可用或不属于平台');
}

function unpack(raw: string | null) {
  if (!raw) throw conflict();
  const record = parseLevelActivationJson(raw) as Record<string, unknown>;
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw conflict();
  const field = (key: string) => {
    const value = record[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) return (value as Record<string, unknown>).value;
    return value;
  };
  const pic = field('pic');
  return { record, code: orderStatus(field('order_status')), pic: picture(Array.isArray(pic) && pic.length === 1 ? pic[0] : pic) };
}

async function snapshot(db: DbClient, gid: number) {
  const groups = await db.select({ id: systemGroup.id, config: systemGroup.configName, version: sql<string>`xmin::text`,
    fields: sql<string | null>`case when octet_length(${systemGroup.fields}) <= 16384 then ${systemGroup.fields} end`,
  }).from(systemGroup).where(sql`lower(btrim(${systemGroup.configName})) = ${name}`).limit(2);
  const group = groups[0];
  if (groups.length !== 1 || group.id !== gid || group.config !== name) throw missing();
  const { labels } = groupHistoryDefinition(group.fields, 'order');
  const fields = parseLevelActivationJson(group.fields!) as { title: string; type: string }[];
  const statusType = fields.find(item => item.title === 'order_status')?.type;
  if (!statusType || !['select', 'radio'].includes(statusType) || !fields.some(item => item.title === 'pic' && item.type === 'upload')
    || !labels.size || labels.size > 100 || [...labels.keys()].some(code => String(Number(code)) !== code)) throw conflict();
  const rows = await db.select({ id: systemGroupData.id, sort: systemGroupData.sort, addTime: systemGroupData.addTime, status: systemGroupData.status,
    version: sql<string>`xmin::text`, value: sql<string | null>`case when octet_length(${systemGroupData.value}) <= 16384 then ${systemGroupData.value} end`,
  }).from(systemGroupData).where(eq(systemGroupData.gid, gid)).orderBy(systemGroupData.id).limit(101);
  if (rows.length > 100 || rows.some(row => row.id < 1 || !row.value || ![0, 1].includes(row.status))) throw conflict();
  return { group, labels, statusType, rows };
}

export class AdminOrderImages {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly key: string) {}

  private sign(input: unknown) {
    if (!this.key) throw conflict();
    return createHmac('sha256', this.key).update('admin.order-images.v1\0').update(JSON.stringify(input)).digest('hex');
  }
  private revision(id: number, state: Awaited<ReturnType<typeof snapshot>>) {
    return this.sign([this.actor.id, this.actor.authVersion, this.actor.expiresAt, id, state.group, state.rows]);
  }

  form(id: number, params: URLSearchParams) {
    const gid = integer(params.get('gid'), 1);
    if (params.size !== 1) throw invalid();
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, grant));
      const state = await snapshot(db, gid), row = state.rows.find(item => item.id === id);
      if (id && !row) throw missing();
      const item = row && unpack(row.value);
      const used = new Set(state.rows.filter(entry => entry.id !== id).map(entry => unpack(entry.value).code));
      const options = [...state.labels].filter(([code]) => !used.has(code)).map(([value, label]) => ({ value, label }));
      if (!options.length || (item && !options.some(option => option.value === item.code))) throw conflict();
      if (item) await verifyPicture(db, item.pic, false);
      const revision = this.revision(id, state), request_id = crypto.randomUUID();
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { title: id ? '编辑订单图片' : '添加订单图片', gid, revision, request_id, status: true,
        action: 'setting/order_data' + (id ? '/' + id : ''), method: id ? 'PUT' : 'POST', rules: [
          ...Object.entries({ gid, revision, request_id }).map(([field, value]) => ({ type: 'hidden', field, value })),
          { type: 'select', field: 'order_status', title: '订单状态', value: item?.code ?? options[0].value, options },
          { type: 'input', field: 'pic', title: '图片稳定地址', value: item?.pic ?? '' },
          { type: 'inputNumber', field: 'sort', title: '排序', value: row?.sort ?? 0, props: { min: 0 } },
          { type: 'radio', field: 'status', title: '状态', value: row?.status ?? 1, options: [{ value: 1, label: '显示' }, { value: 0, label: '隐藏' }] },
        ] };
    }).catch(adminAuthorityWriteError);
  }

  mutate(operation: ImageOperation, id: number, pathStatus: string | undefined, body: Record<string, unknown>) {
    const full = operation === 'create' || operation === 'update';
    const allowed = ['gid', 'request_id', 'revision', ...(full ? ['pic', 'order_status', 'sort', 'status'] : [])];
    if (Object.keys(body).some(key => !allowed.includes(key)) || typeof body.revision !== 'string'
      || !/^[a-f0-9]{64}$/.test(body.revision)) throw invalid();
    if (operation === 'create') {
      if (id !== 0) throw invalid();
    } else integer(id, 1);
    const gid = integer(body.gid, 1), requestId = normalizeOutRequestKey(body.request_id);
    const draft = full ? { code: orderStatus(body.order_status), pic: picture(body.pic), sort: integer(body.sort, 0, 1000000) } : null;
    const status = operation === 'delete' ? null : integer(full ? body.status : pathStatus, 0, 1);
    const method = operation === 'create' ? 'POST' : operation === 'delete' ? 'DELETE' : 'PUT';
    const path = '/setting/order_data/request/' + requestId;
    const hash = this.sign([operation, id, gid, requestId, body.revision, draft, status]);
    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (db, live) => {
      authorize(live);
      const [locked] = await db.select({ id: systemGroup.id }).from(systemGroup)
        .where(and(eq(systemGroup.id, gid), eq(systemGroup.configName, name))).for('share', { noWait: true });
      if (!locked) throw missing();
      await db.execute(sql`LOCK TABLE ONLY public.system_group_data IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      const prior = await db.select().from(systemLog).where(and(eq(systemLog.type, logType), eq(systemLog.path, path))).limit(2);
      const before = await snapshot(db, gid);
      if (prior.length) {
        const match = /^v1:([1-9]\d{0,9}):([a-f0-9]{64})$/.exec(prior[0].action);
        if (prior.length !== 1 || !match || match[2] !== hash || prior[0].adminId !== live.id || prior[0].method !== method
          || prior[0].page !== name || (id && Number(match[1]) !== id)) throw conflict();
        await assertAdminLegacyProductReadDeadline(db, this.actor);
        return { id: Number(match[1]), request_id: requestId, replayed: true };
      }
      const row = before.rows.find(entry => entry.id === id);
      if (id && !row) throw missing();
      if (this.revision(id, before) !== body.revision) throw conflict();
      const where = and(eq(systemGroupData.id, id), eq(systemGroupData.gid, gid));
      const returning = { id: systemGroupData.id };
      const addTime = row?.addTime ?? Math.floor(Date.now() / 1000);
      let changed: { id: number }[], value = row?.value;
      if (draft) {
        if (!before.labels.has(draft.code)) throw invalid();
        if (before.rows.some(entry => entry.id !== id && unpack(entry.value).code === draft.code))
          throw new ValidateException('该订单状态已配置图片');
        await verifyPicture(db, draft.pic, true);
        const record: Record<string, unknown> = row ? unpack(row.value).record : {};
        for (const [field, type, next] of [['order_status', before.statusType, draft.code], ['pic', 'upload', draft.pic]]) {
          const old = record[field];
          record[field] = { ...(old && typeof old === 'object' && !Array.isArray(old) ? old : {}), type, value: next };
        }
        value = JSON.stringify(record);
        const values = { value, status: status!, sort: draft.sort };
        changed = row ? await db.update(systemGroupData).set(values).where(where).returning(returning)
          : await db.insert(systemGroupData).values({ ...values, gid, addTime }).returning(returning);
      } else if (operation === 'status') {
        if (status === 1) {
          const current = unpack(row!.value);
          if (!before.labels.has(current.code) || before.rows.some(entry => entry.id !== id && unpack(entry.value).code === current.code)) throw conflict();
          await verifyPicture(db, current.pic, true);
        }
        changed = await db.update(systemGroupData).set({ status: status! }).where(where).returning(returning);
      } else {
        changed = await db.delete(systemGroupData).where(where).returning(returning);
      }
      if (changed.length !== 1 || changed[0].id < 1 || (id && id !== changed[0].id)) throw conflict();
      const saved = changed[0].id;
      await recordLegacyMutation(db, { adminId: live.id, type: logType, path, page: name, method, action: `v1:${saved}:${hash}` });
      const after = await snapshot(db, gid), result = after.rows.find(entry => entry.id === saved);
      if (JSON.stringify(after.group) !== JSON.stringify(before.group)
        || JSON.stringify(after.rows.filter(entry => entry.id !== saved)) !== JSON.stringify(before.rows.filter(entry => entry.id !== id))
        || (operation === 'delete' ? !!result : !result || result.addTime !== addTime || result.value !== value || result.status !== status || result.sort !== (draft?.sort ?? row?.sort))) throw conflict();
      if (result?.status === 1) await verifyPicture(db, unpack(result.value).pic, false);
      authorize(await loadAdminAuthorityLiveActor(db, this.actor, grant));
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { id: saved, request_id: requestId, replayed: false };
    });
  }
}
