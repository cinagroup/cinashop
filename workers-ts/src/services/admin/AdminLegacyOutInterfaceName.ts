import { createHmac } from 'node:crypto';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { outInterface as catalog, systemLog } from '@/models/schema';
import { outRuntimeStatus } from '@/services/out/OutApiService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

const grant = 'external_interface_name.manage', type = 'out_interface_name', page = '修改外部接口显示名';
const invalid = () => new ValidateException('接口编号、名称或版本无效');
const conflict = () => new HttpApiException('接口目录或请求已变化，请重新核对', 409, 409);
function allowed(live: AdminAuthorityLiveActor) {
  return live.divisionId === 0 && (live.level === 0 || (hasAdminPermission(live.keys, grant)
    && hasAdminPermission(live.keys, 'external_api.manage')));
}
function authorize(live: AdminAuthorityLiveActor) {
  if (!allowed(live)) throw new AuthException('无权修改接口名称', ApiErrorCode.ERR_AUTH);
}

// Do not bring example bodies or request documentation into the write path.
// Include an active root's version to invalidate stale child edit sessions.
async function state(db: DbClient, id: number, lock = false) {
  const query = db.select({ id: catalog.id, pid: catalog.pid, type: catalog.type, name: catalog.name,
    method: catalog.method, url: catalog.url, version: sql<string>`xmin::text`,
    parent: sql<string | null>`(select root.xmin::text from out_interface root
      where root.id=out_interface.pid and root.pid=0 and root.type=0 and root.is_del=0)`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${catalog}) - 'name')::text,'UTF8')),'hex')`,
  }).from(catalog).where(and(eq(catalog.id,id),eq(catalog.isDel,0)));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) throw new NotFoundException('接口不存在');
  return row;
}
type Row = Awaited<ReturnType<typeof state>>;
function editable(row: Row) {
  if (row.type === 0) return row.pid === 0;
  return row.type === 1 && row.pid > 0 && !!row.parent && /^(GET|PUT|POST|DELETE)$/iu.test(row.method)
    && !/\s|\/\/|[?#\\]/u.test(row.url) && outRuntimeStatus(row.method, row.url) !== 'not_migrated';
}
function digest(key: string, actor: AdminAuthorityActor, data: unknown) {
  return createHmac('sha256', key).update(JSON.stringify([type, actor.id, actor.authVersion, actor.expiresAt, data])).digest('hex');
}
const tag = (row: Row, key: string, actor: AdminAuthorityActor) => '"' + digest(key, actor, ['edit',row]) + '"';

export async function interfaceNameTag(db: DbClient, id: number, actor: AdminAuthorityActor, live: AdminAuthorityLiveActor, key: string) {
  if (!allowed(live)) return undefined;
  const row = await state(db,id);
  return editable(row) ? tag(row,key,actor) : undefined;
}

export function validInterfaceName(name: unknown): name is string {
  return typeof name === 'string' && !!name && name.trim() === name && name.length <= 500 && [...name].length <= 255
    && /^[\p{L}\p{N} ()（）·、_-]+$/u.test(name)
    && !/password|token|secret|bearer|authorization|密钥|口令|密码|[a-z0-9_-]{32}|\d{7}/iu.test(name.normalize('NFKC'));
}

export function renameOutInterface(container: Container, actor: AdminAuthorityActor, key: string,
  version: string | null, input: Record<string,unknown>) {
  const { id, name, request_id: requestId } = input;
  if (Object.keys(input).length !== 3 || typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 2147483647
    || !validInterfaceName(name)
    || !version || !/^"[a-f0-9]{64}"$/u.test(version)
    || typeof requestId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(requestId))
    throw invalid();
  const path = '/setting/system_out/interface/edit_name/' + requestId;
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx,live) => {
    authorize(live);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('admin.out.interface.names.v1'))`);
    const journal = () => tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.path,path),eq(systemLog.type,type))).limit(2);
    const prior = await journal();
    const row = await state(tx,id,true);
    if (!editable(row)) throw conflict();
    const receipt = (saved: Row) => 'v1:' + digest(key,actor,['saved',path,id,name,version,saved]);
    if (prior.length) {
      const event = prior[0];
      if (prior.length !== 1 || event.page !== page || event.method !== 'PUT' || event.storeId || event.merchantId
        || event.action !== receipt(row) || row.name !== name) throw conflict();
    } else {
      if (tag(row,key,actor) !== version) throw conflict();
      const duplicate = await tx.select({ id: catalog.id }).from(catalog).where(and(ne(catalog.id,id),
        eq(catalog.pid,row.pid),eq(catalog.isDel,0),sql`lower(trim(${catalog.name}))=lower(${name})`)).limit(1);
      if (duplicate.length) throw conflict();
      const updated = await tx.update(catalog).set({ name }).where(and(eq(catalog.id,id),eq(catalog.isDel,0),
        sql`xmin::text=${row.version}`)).returning({ version: sql<string>`xmin::text` });
      if (updated.length !== 1) throw conflict();
      const action = receipt({ ...row, name, version: updated[0].version });
      await recordLegacyMutation(tx,{ adminId: actor.id, path, type, page, method: 'PUT', action });
      if ((await journal()).length !== 1 || receipt(await state(tx,id)) !== action) throw conflict();
    }
    authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
    await assertAdminLegacyProductReadDeadline(tx,actor);
    return { id, name, request_id: requestId, replayed: prior.length !== 0 };
  }).catch((error: unknown) => {
    let cause = error;
    for (let depth = 0; depth < 4 && cause && typeof cause === 'object'; depth++) {
      if ('code' in cause && cause.code === '42501') throw new ServiceUnavailableException('接口名称编辑权限尚未就绪');
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    throw error;
  });
}
