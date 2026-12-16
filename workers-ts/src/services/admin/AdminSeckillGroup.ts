import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemGroup as group, systemGroupData as data, systemLog as log } from '@/models/schema';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { groupHistoryDefinition } from './AdminGroupHistory';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const config = 'routine_seckill_time', grant = 'seckill_group.manage', logType = 'seckill_group';
const conflict = () => new HttpApiException('旧秒杀组已变化或数据异常，请重新核对', 409, 409);
const invalid = () => new ValidateException('旧秒杀组参数无效');
const missing = () => new NotFoundException('旧秒杀组或条目不存在');
export type SlotOperation = 'create' | 'update' | 'status' | 'delete';

function authorize(actor: AdminAuthorityLiveActor) {
  if (actor.divisionId !== 0 || (actor.level !== 0 && ['group_definition.view', 'seckill_time.manage', 'config.manage']
    .some(key => !hasAdminPermission(actor.keys, key)))) throw new AuthException('无权维护旧秒杀组', ApiErrorCode.ERR_AUTH);
}

function integer(value: unknown, min: number, max = 2147483647) {
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^(0|[1-9]\d{0,9})$/u.test(String(value))
    || Number(value) < min || Number(value) > max) throw invalid();
  return Number(value);
}
function range(time: unknown, continued: unknown) {
  const start = integer(time, 0, 23);
  return { time: start, continued: integer(continued, 1, 24 - start) };
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function unpack(raw: string | null) {
  if (!raw) throw conflict();
  try {
    const obj = parseLevelActivationJson(raw);
    if (!record(obj)) throw conflict();
    const field = (v: unknown) => record(v) ? v.value : v;
    return { obj, ...range(field(obj.time), field(obj.continued)) };
  } catch { throw conflict(); }
}

// Only the old SystemGroupData keys are addressed. A group item ID never
// identifies a current store_seckill_time record or an activity.
async function snapshot(db: DbClient, gid: number) {
  const groups = await db.select({ id: group.id, name: group.configName, version: sql<string>`xmin::text`,
    fields: sql<string | null>`case when octet_length(${group.fields}) <= 16384 then ${group.fields} end`,
  }).from(group).where(sql`lower(btrim(${group.configName})) = ${config}`).limit(2);
  if (groups.length !== 1 || groups[0].name !== config || groups[0].id !== gid) throw missing();
  const definition = groups[0];
  const { fieldTypes } = groupHistoryDefinition(definition.fields, 'seckill');
  const fields = [...fieldTypes].map(([key, type]) => {
    if (!['input', 'number', 'inputNumber'].includes(type)) throw conflict();
    return { key, type };
  });
  const rows = await db.select({ id: data.id, sort: data.sort, status: data.status, addTime: data.addTime,
    revision: sql<string>`xmin::text`,
    value: sql<string | null>`case when octet_length(${data.value}) <= 16384 then ${data.value} end`,
  }).from(data).where(eq(data.gid, gid)).orderBy(data.id).limit(101);
  if (rows.length > 100 || rows.some(row => row.id < 1 || !row.value || ![0, 1].includes(row.status))) throw conflict();
  return { definition, rows, fields };
}
type State = Awaited<ReturnType<typeof snapshot>>;

export class AdminSeckillGroup {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly key: string) {}
  private sign(value: unknown) {
    if (!this.key) throw conflict();
    return createHmac('sha256', this.key).update('admin.seckill-group.v1\0').update(JSON.stringify(value)).digest('hex');
  }
  private revision(id: number, state: State) {
    return this.sign([this.actor.id, this.actor.authVersion, this.actor.expiresAt, id, state.definition, state.rows]);
  }
  form(id: number, params: URLSearchParams) {
    if (params.size !== 1) throw invalid();
    const gid = integer(params.get('gid'), 1);
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, grant));
      const state = await snapshot(db, gid), row = state.rows.find(item => item.id === id);
      if (id && !row) throw missing();
      if (!id && state.rows.length >= 100) throw conflict();
      const item = row && unpack(row.value);
      const revision = this.revision(id, state), request_id = crypto.randomUUID();
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { title: id ? '编辑旧秒杀时段' : '添加旧秒杀时段', gid, request_id, revision, status: true,
        source: 'system_group_data', config_name: config, action: 'setting/seckill_data' + (id ? '/' + id : ''),
        method: id ? 'PUT' : 'POST', rules: [
          ...Object.entries({ gid, revision, request_id }).map(([field, value]) => ({ type: 'hidden', field, value })),
          { type: 'inputNumber', field: 'time', title: '开始小时', value: item?.time ?? 0, props: { min: 0, max: 23 } },
          { type: 'inputNumber', field: 'continued', title: '持续小时', value: item?.continued ?? 1, props: { min: 1, max: 24 } },
          { type: 'inputNumber', field: 'sort', title: '排序', value: row?.sort ?? 0, props: { min: 0, max: 1000000 } },
          { type: 'radio', field: 'status', title: '状态', value: row?.status ?? 0,
            options: [{ value: 1, label: '显示' }, { value: 0, label: '隐藏' }] },
        ] };
    }).catch(adminAuthorityWriteError);
  }

  mutate(operation: SlotOperation, id: number, pathStatus: string | undefined, body: Record<string, unknown>) {
    const full = operation === 'create' || operation === 'update';
    const allowed = ['gid', 'revision', 'request_id', ...(full ? ['time', 'continued', 'sort', 'status'] : [])];
    if (Object.keys(body).some(k => !allowed.includes(k)) || typeof body.revision !== 'string'
      || !/^[0-9a-f]{64}$/u.test(body.revision) || (operation === 'create' && id !== 0)) throw invalid();
    if (operation !== 'create') integer(id, 1);
    const gid = integer(body.gid, 1), requestId = normalizeOutRequestKey(body.request_id);
    const draft = full ? { ...range(body.time, body.continued), sort: integer(body.sort, 0, 1000000) } : null;
    const status = operation === 'delete' ? null : integer(full ? body.status : pathStatus, 0, 1);
    const method = operation === 'create' ? 'POST' : operation === 'delete' ? 'DELETE' : 'PUT';
    const path = '/setting/seckill_data/request/' + requestId;
    const digest = this.sign([operation, id, gid, requestId, body.revision, draft, status]);
    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (db, live) => {
      authorize(live);
      const [locked] = await db.select({ id: group.id }).from(group)
        .where(and(eq(group.id, gid), eq(group.configName, config))).for('share', { noWait: true });
      if (!locked) throw missing();
      await db.execute(sql`LOCK TABLE ONLY public.system_group_data IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      const before = await snapshot(db, gid);
      const prior = await db.select().from(log).where(and(eq(log.type, logType), eq(log.path, path))).limit(2);
      if (prior.length) {
        const match = /^v1:([1-9]\d{0,9}):([a-f0-9]{64})$/u.exec(prior[0].action);
        if (prior.length !== 1 || !match || match[2] !== digest || prior[0].adminId !== live.id || prior[0].method !== method
          || prior[0].page !== config || (id && Number(match[1]) !== id)) throw conflict();
        await assertAdminLegacyProductReadDeadline(db, this.actor);
        return { id: Number(match[1]), request_id: requestId, replayed: true };
      }
      const row = before.rows.find(item => item.id === id);
      if (id && !row) throw missing();
      if (this.revision(id, before) !== body.revision || (!row && before.rows.length >= 100)) throw conflict();
      if (status === 1) {
        const next = draft ?? unpack(row!.value);
        for (const other of before.rows) {
          if (other.status !== 1 || other.id === id) continue;
          const active = unpack(other.value);
          if (next.time < active.time + active.continued && active.time < next.time + next.continued)
            throw new ValidateException('显示的旧秒杀时段不能重叠');
        }
      }
      const where = and(eq(data.gid, gid), eq(data.id, id));
      const addTime = row?.addTime ?? Math.floor(Date.now() / 1000);
      let changed: { id: number }[], value = row?.value;
      if (draft) {
        const obj: Record<string, unknown> = row ? unpack(row.value).obj : {};
        for (const { key, type } of before.fields) {
          const old = obj[key];
          const next = String(key === 'time' ? draft.time : draft.continued);
          obj[key] = { ...(record(old) ? old : {}), type, value: next };
        }
        value = JSON.stringify(obj);
        const fields = { value, sort: draft.sort, status: status! };
        changed = row ? await db.update(data).set(fields).where(where).returning({ id: data.id })
          : await db.insert(data).values({ ...fields, gid, addTime }).returning({ id: data.id });
      } else if (operation === 'status') {
        changed = await db.update(data).set({ status: status! }).where(where).returning({ id: data.id });
      } else changed = await db.delete(data).where(where).returning({ id: data.id });
      if (changed.length !== 1 || changed[0].id < 1 || (id && changed[0].id !== id)) throw conflict();
      const saved = changed[0].id;
      await recordLegacyMutation(db, { adminId: live.id, type: logType, path, page: config, method, action: `v1:${saved}:${digest}` });
      const after = await snapshot(db, gid), result = after.rows.find(item => item.id === saved);
      if (JSON.stringify(after.definition) !== JSON.stringify(before.definition)
        || JSON.stringify(after.rows.filter(r => r.id !== saved)) !== JSON.stringify(before.rows.filter(r => r.id !== id))
        || (operation === 'delete' ? !!result : !result || result.value !== value || result.addTime !== addTime
          || result.sort !== (draft?.sort ?? row?.sort) || result.status !== status)) throw conflict();
      authorize(await loadAdminAuthorityLiveActor(db, this.actor, grant));
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { id: saved, request_id: requestId, replayed: false };
    });
  }
}
