import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemGroup as group, systemGroupData as data, systemLog } from '@/models/schema';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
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

export async function createGroupDefinition(container: Container, actor: AdminAuthorityActor, key: string, input: Record<string, unknown>) {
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
      const rows = await tx.select().from(group).where(eq(group.configName, configName)).limit(2).for('share', { noWait: true });
      const row = rows[0];
      if (rows.length !== 1 || !row || id < 1 || row.id !== id || row.cateId !== definition.cateId || row.name !== definition.name
        || row.info !== definition.info || row.fields !== definition.fields) throw conflict();
      operationalFields(row.fields);
      authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
      await assertAdminLegacyProductReadDeadline(tx, actor);
    };
    if (prior.length) {
      const match = /^v1:([1-9]\d{0,9}):([a-f0-9]{64})$/u.exec(prior[0].action);
      if (prior.length !== 1 || prior[0].page !== page || prior[0].method !== 'POST' || prior[0].merchantId || prior[0].storeId
        || !match || match[2] !== hash) throw conflict();
      const id = Number(match[1]);
      await verify(id);
      return { id, config_name: configName, request_id: requestId, replayed: true };
    }
    const current = await catalog(tx, actor, key);
    if (revision !== current.revision || !current.options.some(item => item.value === configName)) throw conflict();
    // Old imports can leave orphan gid references. Neither adopt nor delete them.
    await tx.execute(sql`LOCK TABLE ONLY public.system_group_data IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const rows = await tx.insert(group).values(definition).onConflictDoNothing().returning({ id: group.id });
    if (rows.length !== 1 || rows[0].id < 1) throw conflict();
    const { id } = rows[0];
    await recordLegacyMutation(tx, { adminId: actor.id, path, type, page, method: 'POST', action: `v1:${id}:${hash}` });
    if ((await tx.select({ id: data.id }).from(data).where(eq(data.gid, id)).limit(1)).length) throw conflict();
    await verify(id);
    return { id, config_name: configName, request_id: requestId, replayed: false };
  });
}
