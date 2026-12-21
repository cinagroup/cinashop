import { createHmac } from 'node:crypto';
import { and, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemGroup as group, systemGroupData as data, systemLog } from '@/models/schema';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { OPERATIONAL_GROUPS, operationalFields, operationalName, type OperationalGroupName } from './AdminOperationalGroupDataInput';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const keys = Object.keys(OPERATIONAL_GROUPS) as OperationalGroupName[];
const grant = 'group_creation.manage', type = 'group_creation', page = '创建运营图片组';
const invalid = () => new ValidateException('数据组名称、定义或表单参数无效');
const conflict = () => new HttpApiException('数据组已存在、关联数据不为空或表单已变化，请重新核对', 409, 409);
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId || (live.level !== 0 && ['group_definition.view', 'operational_group.manage', 'config.manage']
    .some(permission => !hasAdminPermission(live.keys, permission)))) throw new AuthException('无权创建运营图片组', ApiErrorCode.ERR_AUTH);
}

function sign(key: string, value: unknown) {
  return createHmac('sha256', key).update(JSON.stringify(value)).digest('hex');
}

async function catalog(db: DbClient, actor: AdminAuthorityActor, key: string) {
  const rows = await db.select({ id: group.id, name: group.configName, version: sql<string>`xmin::text` })
    .from(group).where(inArray(group.configName, keys)).orderBy(group.id).limit(keys.length + 1);
  const present = new Set(rows.map(row => row.name));
  if (present.size !== rows.length || rows.some(row => row.id < 1)) throw conflict();
  return { options: keys.filter(name => !present.has(name)).map(value => ({ label: OPERATIONAL_GROUPS[value], value })),
    revision: sign(key, ['admin.group.create.v1', actor.id, actor.authVersion, actor.expiresAt, keys, rows]) };
}

function fields() {
  return [
    { name: '图片', title: 'img', type: 'upload', param: '' },
    { name: '说明', title: 'comment', type: 'input', param: '' },
    { name: '链接', title: 'link', type: 'input', param: '' },
  ];
}
export function groupCreationForm(container: Container, actor: AdminAuthorityActor, key: string, query: URLSearchParams) {
  const selected = query.has('config_name') ? operationalName(query.get('config_name')) : undefined;
  if (query.size !== (selected ? 1 : 0)) throw invalid();
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    const { options, revision } = await catalog(db, actor, key);
    const name = selected ?? options[0]?.value;
    if (!name || !options.some(item => item.value === name)) throw conflict();
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { title: page, action: 'setting/group', method: 'POST', status: true, rules: [
      { type: 'select', field: 'config_name', title: '配置标识', value: name, options },
      { type: 'input', field: 'name', title: '数据组名称', value: OPERATIONAL_GROUPS[name], props: { maxlength: 50 } },
      { type: 'input', field: 'info', title: '简介', value: '', props: { maxlength: 256 } },
      { type: 'hidden', field: 'cate_id', value: 0 },
      { type: 'hidden', field: 'revision', value: revision },
      { type: 'hidden', field: 'request_id', value: crypto.randomUUID() },
    ], fields: fields() };
  });
}

function label(value: unknown, max: number, optional = false) {
  if (typeof value !== 'string' || value.trim() !== value || (!value && !optional) || [...value].length > max
    || /[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) throw invalid();
  return value;
}

const versioned = { ...getTableColumns(group), version: sql<string>`xmin::text` };
const removal = 'group_removal.manage';
function canUndo(live: AdminAuthorityLiveActor) {
  return live.level === 0 || (live.keys.has(grant) && live.keys.has(removal));
}

function stamp(key: string, token: string, hash: string, row: typeof group.$inferSelect & { version: string }) {
  return sign(key, ['group.created.v2', token, hash, row.id, row.cateId, row.name, row.info, row.configName, row.fields, row.version]);
}
function etag(key: string, token: string, request: string, action: string) {
  return '"' + sign(key, ['group.undo.v2', token, request, action]) + '"';
}

export async function createGroupDefinition(container: Container, actor: AdminAuthorityActor, key: string,
  input: Record<string, unknown>, token: string) {
  const { revision } = input;
  if (Object.keys(input).length !== 6 || input.cate_id !== 0 || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision))
    throw invalid();
  const configName = operationalName(input.config_name), requestId = normalizeOutRequestKey(input.request_id);
  // Never accept arbitrary dynamic rules, visibility flags, IDs or entries.
  const definition = { name: label(input.name, 50), info: label(input.info, 256, true), cateId: 0,
    configName, fields: JSON.stringify(fields()) };
  const path = '/setting/group/request/' + requestId;
  const hash = sign(key, [type, actor.id, requestId, revision, definition]);
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    // Capture the whole empty-slot set, including keys without a row yet.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin.operational.group.creation.v1'))`);
    const prior = await tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.type, type), eq(systemLog.path, path))).limit(2);
    const verify = async (id: number) => {
      const rows = await tx.select(versioned).from(group).where(eq(group.configName, configName)).limit(2).for('share', { noWait: true });
      const row = rows[0];
      if (rows.length !== 1 || !row || id < 1 || row.id !== id || row.cateId !== definition.cateId || row.name !== definition.name
        || row.info !== definition.info || row.fields !== definition.fields) throw conflict();
      operationalFields(row.fields);
      const current = await loadAdminAuthorityLiveActor(tx, actor, grant);
      authorize(current);
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { row, allowed: canUndo(current) };
    };
    if (prior.length) {
      const secured = /^v2:([1-9]\d{0,9}):([a-f0-9]{64}):([a-f0-9]{64})$/u.exec(prior[0].action);
      const match = secured ?? /^v1:([1-9]\d{0,9}):([a-f0-9]{64})$/u.exec(prior[0].action);
      if (prior.length !== 1 || prior[0].page !== page || prior[0].method !== 'POST' || prior[0].merchantId || prior[0].storeId
        || !match || match[2] !== hash) throw conflict();
      const id = Number(match[1]);
      const { row, allowed } = await verify(id);
      const undo = secured && allowed && token && secured[3] === stamp(key, token, hash, row)
        ? etag(key, token, requestId, prior[0].action) : undefined;
      return { id, config_name: configName, request_id: requestId, replayed: true, ...(undo ? { undo } : {}) };
    }
    const current = await catalog(tx, actor, key);
    if (revision !== current.revision || !current.options.some(item => item.value === configName)) throw conflict();
    // Old imports can leave orphan gid references. Neither adopt nor delete them.
    await tx.execute(sql`LOCK TABLE ONLY public.system_group_data IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const rows = await tx.insert(group).values(definition).onConflictDoNothing().returning(versioned);
    if (rows.length !== 1 || rows[0].id < 1) throw conflict();
    const { id } = rows[0];
    const seal = token && canUndo(live) ? stamp(key, token, hash, rows[0]) : undefined;
    const action = seal ? `v2:${id}:${hash}:${seal}` : `v1:${id}:${hash}`;
    await recordLegacyMutation(tx, { adminId: actor.id, path, type, page, method: 'POST', action });
    if ((await tx.select({ id: data.id }).from(data).where(eq(data.gid, id)).limit(1)).length) throw conflict();
    const { row, allowed } = await verify(id);
    if (seal && (!allowed || stamp(key, token, hash, row) !== seal)) throw conflict();
    const undo = seal ? etag(key, token, requestId, action) : undefined;
    return { id, config_name: configName, request_id: requestId, replayed: false, ...(undo ? { undo } : {}) };
  });
}

export function removeCreatedGroup(container: Container, actor: AdminAuthorityActor, key: string, id: number,
  request: string | undefined, tag: string | undefined, token: string) {
  const requestId = normalizeOutRequestKey(request);
  if (!token || request !== requestId || !tag || !/^"[a-f0-9]{64}"$/u.test(tag)
    || !Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw invalid();
  const source = '/setting/group/request/' + requestId, path = '/setting/group/remove/' + requestId;
  const label = '撤销新建运营图片组';
  const check = (live: AdminAuthorityLiveActor) => {
    authorize(live);
    if (!canUndo(live)) throw new AuthException('无权撤销运营图片组', ApiErrorCode.ERR_AUTH);
  };
  return withAdminAuthorityWriteTx(container, actor, removal, async (tx, live) => {
    check(live);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin.operational.group.creation.v1'))`);
    const log = (route: string) => tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.type, type), eq(systemLog.path, route))).limit(2);
    const creation = await log(source), event = creation[0];
    if (creation.length !== 1 || event.page !== page || event.method !== 'POST' || event.storeId || event.merchantId
      || tag !== etag(key, token, requestId, event.action)) throw conflict();
    const match = /^v2:([1-9]\d{0,9}):([a-f0-9]{64}):([a-f0-9]{64})$/u.exec(event.action);
    if (!match || Number(match[1]) !== id) throw conflict();
    const action = 'undo:' + id + ':' + sign(key, [path, actor.id, event.action]);
    const prior = await log(path);
    if (prior.length) {
      const entry = prior[0];
      if (prior.length !== 1 || entry.action !== action || entry.page !== label || entry.method !== 'DELETE'
        || entry.merchantId || entry.storeId) throw conflict();
    } else {
      const [row] = await tx.select(versioned).from(group).where(eq(group.id, id)).for('update', { noWait: true });
      if (!row || row.cateId !== 0 || !keys.some(key => key === row.configName)
        || row.fields !== JSON.stringify(fields()) || stamp(key, token, match[2], row) !== match[3]) throw conflict();
      await tx.execute(sql`LOCK TABLE ONLY public.system_group_data IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      // An emptied group with an earlier operational write still has consumers and receipts.
      const unused = async () => {
        if ((await tx.select({ id: data.id }).from(data).where(eq(data.gid, id)).limit(1)).length
          || (await tx.select({ id: systemLog.id }).from(systemLog).where(and(eq(systemLog.type, 'operational_group_data'),
            eq(systemLog.page, row.configName))).limit(1)).length) throw conflict();
      };
      await unused();
      const deleted = await tx.delete(group).where(eq(group.id, id)).returning({ id: group.id });
      if (deleted.length !== 1 || deleted[0].id !== id) throw conflict();
      await recordLegacyMutation(tx, { adminId: actor.id, path, type, page: label, method: 'DELETE', action });
      await unused();
      if (JSON.stringify(await log(source)) !== JSON.stringify(creation) || (await log(path)).length !== 1
        || (await tx.select({ id: group.id }).from(group).where(eq(group.configName,row.configName)).limit(1)).length) throw conflict();
    }
    if ((await tx.select({ id: group.id }).from(group).where(eq(group.id, id))).length) throw conflict();
    check(await loadAdminAuthorityLiveActor(tx, actor, removal));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, request_id: requestId, removed: true, replayed: prior.length !== 0 };
  }).catch((error: unknown) => {
    let cause = error;
    for (let depth = 0; depth < 4 && cause && typeof cause === 'object'; depth++) {
      if ('code' in cause && cause.code === '42501') throw new ServiceUnavailableException('数据组删除权限尚未就绪');
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    throw error;
  });
}
