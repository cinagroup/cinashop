import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemGroup as group, systemLog } from '@/models/schema';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { describeFields } from './AdminLegacyGroupCatalog';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'group_metadata.manage', page = '编辑数据组名称和简介', type = 'group_metadata';
const conflict = () => new HttpApiException('数据组定义或请求已变化，请重新核对', 409, 409);
const invalid = () => new ValidateException('数据组名称、简介或编辑参数无效');

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && ['group_definition.view', 'config.manage']
    .some(permission => !hasAdminPermission(live.keys, permission)))) throw new AuthException('无权编辑数据组', ApiErrorCode.ERR_AUTH);
}

function label(value: unknown, max: number, optional = false) {
  if (typeof value !== 'string' || value.trim() !== value || (!optional && !value) || [...value].length > max
    || /[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) throw invalid();
  return value;
}

// Bind the exact stored definition, including private widget options, without
// rendering or re-serializing the archived JSON in the editor.
async function definition(db: DbClient, id: number, lock = false) {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw invalid();
  const query = db.select({ id: group.id, name: group.name, info: group.info, config_name: group.configName,
    cate_id: group.cateId, version: sql<string>`xmin::text`,
    oversized: sql<boolean>`coalesce(octet_length(${group.fields}),0) > 65536`,
    fields: sql<string | null>`case when octet_length(${group.fields})<=65536 then ${group.fields} end`,
  }).from(group).where(eq(group.id, id)).limit(2);
  const rows = await (lock ? query.for('update', { noWait: true }) : query);
  const row = rows[0];
  if (!row) throw new NotFoundException('数据组不存在');
  if (rows.length !== 1 || row.oversized || row.cate_id < 0 || !/^[a-zA-Z_][a-zA-Z0-9_]{0,49}$/u.test(row.config_name))
    throw conflict();
  describeFields(row.fields);
  try { label(row.name, 50, true); label(row.info, 256, true); } catch { throw conflict(); }
  return row;
}

function signature(key: string, actor: AdminAuthorityActor, purpose: string, data: unknown) {
  return createHmac('sha256', key).update(JSON.stringify([type, purpose, actor.id, actor.authVersion, actor.expiresAt, data])).digest('hex');
}

export function groupMetadataForm(container: Container, actor: AdminAuthorityActor, key: string, id: number) {
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    const row = await definition(db, id);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { title: page, action: 'setting/group/' + id, method: 'PUT', status: true,
      id, config_name: row.config_name, cate_id: row.cate_id, rules: [
        { type: 'input', field: 'name', title: '数据组名称', value: row.name, props: { maxlength: 50 } },
        { type: 'input', field: 'info', title: '简介', value: row.info, props: { maxlength: 256 } },
        { type: 'hidden', field: 'revision', value: signature(key, actor, 'form', row) },
        { type: 'hidden', field: 'request_id', value: crypto.randomUUID() },
      ] };
  }).catch(adminAuthorityWriteError);
}

export function editGroupMetadata(container: Container, actor: AdminAuthorityActor, key: string, id: number, input: Record<string, unknown>) {
  const { revision } = input;
  if (Object.keys(input).length !== 4 || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)) throw invalid();
  const name = label(input.name, 50), info = label(input.info, 256, true);
  const requestId = normalizeOutRequestKey(input.request_id), path = '/setting/group/metadata/' + requestId;
  const digest = signature(key, actor, 'intent', [id, name, info, revision, requestId]);
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${type}),hashtext(${path}))`);
    const journal = () => tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.type, type), eq(systemLog.path, path))).limit(2);
    const prior = await journal();
    const before = await definition(tx, id, true);
    const receipt = (row: typeof before) => 'v1:' + digest + ':' + signature(key, actor, 'saved', row);
    if (prior.length) {
      const event = prior[0];
      if (prior.length !== 1 || event.page !== page || event.method !== 'PUT' || event.storeId || event.merchantId
        || event.action !== receipt(before) || before.name !== name || before.info !== info) throw conflict();
    } else {
      if (signature(key, actor, 'form', before) !== revision) throw conflict();
      const changed = await tx.update(group).set({ name, info }).where(and(eq(group.id, id),
        sql`xmin::text=${before.version}`)).returning({ version: sql<string>`xmin::text` });
      if (changed.length !== 1) throw conflict();
      const expected = { ...before, name, info, version: changed[0].version };
      await recordLegacyMutation(tx, { adminId: actor.id, type, page, path, method: 'PUT', action: receipt(expected) });
      if ((await journal()).length !== 1 || receipt(await definition(tx, id)) !== receipt(expected)) throw conflict();
    }
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, request_id: requestId, replayed: prior.length !== 0 };
  }).catch((error: unknown) => {
    let cause = error;
    for (let depth = 0; depth < 4 && cause && typeof cause === 'object'; depth++) {
      if ('code' in cause && cause.code === '42501') throw new ServiceUnavailableException('数据组编辑权限尚未就绪');
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    throw error;
  });
}
