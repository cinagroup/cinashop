import { createHash, createHmac } from 'node:crypto';
import { and, eq, sql, type SQLWrapper } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { outAccount as account, outInterface as catalog, systemLog } from '@/models/schema';
import { outRequestHash } from '@/services/out/OutIdempotency';
import { normalizeOutRoute, outRuntimeStatus } from '@/services/out/OutApiService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { interfaceNameTag, validInterfaceName } from './AdminLegacyOutInterfaceName';
import { interfaceDocument, interfaceLabel } from './AdminLegacyOutRead';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

const grant = 'external_catalog.manage', type = 'out_catalog', page = '维护外部接口目录';
const invalid = () => new ValidateException('接口定义、文档或版本无效');
const conflict = () => new HttpApiException('目录已变化、存在重复或仍有关联，请重新核对',409,409);
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && ['external_api.manage','external_interface_name.manage']
    .some(key => !hasAdminPermission(live.keys,key)))) throw new AuthException('无权管理外部接口目录',ApiErrorCode.ERR_AUTH);
}

const documents = {
  describe: 'describe', request_params: 'requestParams', return_params: 'returnParams',
  request_example: 'requestExample', return_example: 'returnExample', error_code: 'errorCode',
} as const;
type DocumentKey = typeof documents[keyof typeof documents];
type Patch = Partial<Record<DocumentKey, string | null>> & { name?: string };

function parse(id: number, remove: boolean, version: string | null, input: Record<string, unknown>) {
  const { request_id: uuid } = input;
  if (!Number.isInteger(id) || id < 0 || id > 2147483647 || (remove && !id)
    || (id ? !version || !/^"[a-f0-9]{64}"$/u.test(version) : version !== null)
    || typeof uuid !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(uuid))
    throw invalid();
  const patch: Patch = {};
  if (remove) {
    if (Object.keys(input).length !== 1) throw invalid();
    return { uuid, patch, create: null };
  }
  const allowed = ['id','request_id','name','pid','type','method','url',...Object.keys(documents)];
  if (Object.keys(input).some(key => !allowed.includes(key)) || input.id !== id) throw invalid();
  if (Object.hasOwn(input,'name')) {
    if (!validInterfaceName(input.name)) throw invalid();
    patch.name = input.name;
  }
  for (const [field,key] of Object.entries(documents)) {
    if (!Object.hasOwn(input,field)) continue;
    const value = input[field];
    if (value === null) { patch[key] = null; continue; }
    if (key === 'describe') {
      if (typeof value !== 'string' || value.trim() !== value || interfaceLabel(value) !== value) throw invalid();
      patch[key] = value;
    } else {
      // Never silently strip fields or persist captured credentials. Only
      // structured examples that survive the existing safe reader are accepted.
      if (typeof value !== 'object') throw invalid();
      const text = JSON.stringify(value);
      if (Buffer.byteLength(text) > 65536 || JSON.stringify(interfaceDocument(text)) !== text) throw invalid();
      patch[key] = text;
    }
  }
  if (!Object.keys(patch).length) throw invalid();
  if (id) return { uuid, patch, create: null };
  const { pid, type: kind, method = '', url = '' } = input;
  if (!patch.name || typeof pid !== 'number' || !Number.isInteger(pid) || pid < 0 || pid > 2147483647
    || (kind !== 0 && kind !== 1) || typeof method !== 'string' || typeof url !== 'string') throw invalid();
  if (kind === 0) {
    if (pid !== 0 || method || url) throw invalid();
  } else if (!pid || !/^(GET|POST|PUT|DELETE)$/u.test(method) || url.length > 255
    || normalizeOutRoute(method,url) !== method.toLowerCase() + ' ' + url
    || outRuntimeStatus(method,url) === 'not_migrated') throw invalid();
  return { uuid, patch, create: { pid, type: kind, method, url, name: patch.name, isDel: 0 } };
}

const hash = (column: SQLWrapper) => sql<string | null>`encode(sha256(convert_to(${column},'UTF8')),'hex')`;
const columns = { id: catalog.id, pid: catalog.pid, type: catalog.type, method: catalog.method, url: catalog.url,
  name: catalog.name, isDel: catalog.isDel, version: sql<string>`xmin::text`,
  describe: hash(catalog.describe), requestParams: hash(catalog.requestParams), returnParams: hash(catalog.returnParams),
  requestExample: hash(catalog.requestExample), returnExample: hash(catalog.returnExample), errorCode: hash(catalog.errorCode) };

async function stored(db: DbClient,id: number) {
  const [row] = await db.select(columns).from(catalog).where(eq(catalog.id,id)).for('update',{ noWait: true });
  if (!row) throw new NotFoundException('接口不存在');
  return row;
}
type Stored = Awaited<ReturnType<typeof stored>>;

// A disabled account may later be enabled. A newly allocated ID must not
// reactivate an orphaned import. Do not use the login parser's truncated list.
async function unassigned(db: DbClient, id: number) {
  let cursor: number | undefined;
  for (;;) {
    const rows = await db.select({ id: account.id,
      rules: sql<string | null>`case when coalesce(octet_length(${account.rules}),0)<=65536 then coalesce(${account.rules},'') end`,
    }).from(account).where(and(eq(account.isDel,0),cursor === undefined ? undefined : sql`${account.id}>${cursor}`))
      .orderBy(account.id).limit(64);
    for (const row of rows) {
      if (row.rules === null) throw conflict();
      const text = row.rules.trim();
      if (!text) continue;
      let values: unknown;
      try { values = text.startsWith('[') ? JSON.parse(text) : text.split(',').map(part => part.trim()); }
      catch { throw conflict(); }
      if (!Array.isArray(values) || values.some(value => !['string','number'].includes(typeof value)
        || !/^[1-9]\d{0,9}$/u.test(String(value)) || Number(value)>2147483647 || Number(value)===id)) throw conflict();
    }
    if (rows.length < 64) return;
    cursor = rows[rows.length-1].id;
  }
}

async function verifyTree(db: DbClient, target: Stored, creating: boolean) {
  const rows = await db.select({ id: catalog.id, pid: catalog.pid, name: catalog.name, type: catalog.type,
    url: catalog.url, method: catalog.method }).from(catalog).where(eq(catalog.isDel,0)).orderBy(catalog.id).limit(2049);
  if (rows.length > 2048 || (target.type === 1 && !rows.some(row => row.id === target.pid && !row.pid && !row.type))
    || ((creating || target.isDel || target.type === 1) && rows.some(row => row.pid === target.id))) throw conflict();
  if (target.isDel) return;
  const route = normalizeOutRoute(target.method,target.url);
  if (rows.some(row => row.id !== target.id &&
    ((row.pid === target.pid && row.name.trim().toLowerCase() === target.name.toLowerCase())
      || (target.type === 1 && row.type === 1 && normalizeOutRoute(row.method,row.url) === route)))) throw conflict();
}

export function saveOutCatalog(container: Container, actor: AdminAuthorityActor, key: string, id: number,
  remove: boolean, version: string | null, input: Record<string,unknown>) {
  return withAdminAuthorityWriteTx(container,actor,grant,async (tx,live) => {
    authorize(live);
    const { uuid, patch, create } = parse(id,remove,version,input);
    const path = '/setting/system_out/interface/request/' + uuid, method = remove ? 'DELETE' : 'POST';
    const requestHash = await outRequestHash(input);
    const digest = (data: unknown) => createHmac('sha256',key).update(JSON.stringify([type,actor.id,actor.authVersion,
      actor.expiresAt,id,method,uuid,version,requestHash,data])).digest('hex');
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('admin.out.interface.names.v1'))`);
    const journal = () => tx.select().from(systemLog).where(and(eq(systemLog.adminId,actor.id),
      eq(systemLog.type,type),eq(systemLog.path,path))).limit(2);
    const receipt = (row: Stored) => 'v1:' + row.id + ':' + digest(row);
    const result = (saved: number,replayed: boolean) => ({ id: saved, request_id: uuid, replayed });
    const verify = async () => {
      authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
      await assertAdminLegacyProductReadDeadline(tx,actor);
    };
    const previous = await journal();
    if (previous.length) {
      const event = previous[0], match = /^v1:([1-9]\d{0,9}):[a-f0-9]{64}$/u.exec(event.action);
      if (previous.length !== 1 || event.page !== page || event.method !== method || event.storeId || event.merchantId
        || !match || Number(match[1])>2147483647) throw conflict();
      const row = await stored(tx,Number(match[1]));
      if (event.action !== receipt(row)) throw conflict();
      await verify();
      return result(row.id,true);
    }
    const before = id ? await stored(tx,id) : null;
    if (before) {
      if (before.isDel || await interfaceNameTag(tx,id,actor,live,key) !== version) throw conflict();
      for (const field of ['pid','type','method','url'] as const)
        if (Object.hasOwn(input,field) && input[field] !== before[field]) throw conflict();
    }
    const returned = { id: catalog.id, version: sql<string>`xmin::text` };
    const written = create ? await tx.insert(catalog).values({ ...create,...patch }).onConflictDoNothing().returning(returned)
      : await tx.update(catalog).set(remove ? { isDel: 1 } : patch)
        .where(and(eq(catalog.id,id),eq(catalog.isDel,0),sql`xmin::text=${before!.version}`)).returning(returned);
    if (written.length !== 1 || written[0].id <= 0 || (id && written[0].id !== id)) throw conflict();
    const saved = await stored(tx,written[0].id);
    const expected = before ?? { ...create!, id: saved.id, describe: null, requestParams: null, returnParams: null,
      requestExample: null, returnExample: null, errorCode: null };
    const next: Stored = { ...expected, version: written[0].version, isDel: remove ? 1 : 0 };
    if (patch.name !== undefined) next.name = patch.name;
    for (const field of Object.values(documents)) {
      const value = patch[field];
      if (value !== undefined) next[field] = value === null ? null : createHash('sha256').update(value).digest('hex');
    }
    if ((Object.keys(columns) as (keyof Stored)[]).some(field => saved[field] !== next[field])) throw conflict();
    const action = receipt(saved);
    await recordLegacyMutation(tx,{ adminId: actor.id, path, page, type, method, action });
    if ((await journal()).length !== 1 || receipt(await stored(tx,saved.id)) !== action) throw conflict();
    await verifyTree(tx,saved,!!create);
    if (create || remove) await unassigned(tx,saved.id);
    await verify();
    return result(saved.id,false);
  }).catch((error: unknown) => {
    let cause = error;
    for (let depth = 0; depth < 4 && cause && typeof cause === 'object'; depth++) {
      if ('code' in cause && cause.code === '42501') throw new ServiceUnavailableException('外部接口目录权限尚未就绪');
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    throw error;
  });
}
