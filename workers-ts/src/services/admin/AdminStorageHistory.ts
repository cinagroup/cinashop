import { createHmac } from 'node:crypto';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemAttachment as attachment, systemLog, systemStorage as storage } from '@/models/schema';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const edit = 'storage_domain.manage', remove = 'storage_delete.manage', type = 'storage_history';
const invalid = () => new ValidateException('历史存储域名或操作参数无效');
const conflict = () => new HttpApiException('历史存储状态、引用或操作已变化，请重新核对', 409, 409);
const denied = () => new AuthException('无权维护历史存储', ApiErrorCode.ERR_AUTH);

function authorize(live: AdminAuthorityLiveActor, deleting = false) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!hasAdminPermission(live.keys, 'attachment.manage')
    || !live.keys.has(edit) || (deleting && !live.keys.has(remove))))) throw denied();
  return live.level === 0 || live.keys.has(remove);
}

function signature(key: string, actor: AdminAuthorityActor, purpose: string, data: unknown) {
  return createHmac('sha256', key).update(JSON.stringify([type, purpose, actor.id, actor.authVersion, actor.expiresAt, data])).digest('hex');
}

// The scheme lives in is_ssl. Keep the historical field as a host, never a URL.
export function validHost(value: string) {
  const labels = value.split('.');
  return value.length <= 100 && labels.length >= 2 && /^[a-z]{2,63}$/u.test(labels.at(-1)!)
    && labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))
    && !['localhost','local','internal','intranet','lan','onion'].includes(labels.at(-1)!);
}

function projection() {
  return {
    id: storage.id, name: storage.name, provider: storage.type, domain: storage.domain,
    ssl: storage.isSsl, active: storage.status, deleted: storage.isDelete, updated: storage.updateTime,
    version: sql<string>`xmin::text`,
    // Keep credentials, CNAME and other immutable fields out of the application projection.
    fixed: sql<string>`encode(sha256(convert_to(jsonb_build_array(${storage.accessKey}, ${storage.region},
      ${storage.cname}, ${storage.acl}, ${storage.addTime})::text, 'UTF8')), 'hex')`,
  };
}

async function lookup(db: DbClient, id: number, lock = false) {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) throw invalid();
  const query = db.select(projection()).from(storage).where(eq(storage.id, id));
  const [row] = await (lock ? query.for('update', { noWait:true }) : query);
  if (!row) throw new NotFoundException('历史存储不存在');
  return row;
}
type RecordImage = Awaited<ReturnType<typeof lookup>>;

function eligible(row: RecordImage, active = 0) {
  if (row.deleted === 1) throw new NotFoundException('历史存储不存在');
  if (row.deleted !== 0 || row.active !== active || ![2,3,4].includes(row.provider)
    || ![0,1].includes(row.ssl) || !row.name.trim() || /[<>\p{Cc}\p{Cf}]/u.test(row.name)
    || (row.domain && !validHost(row.domain.toLowerCase()))) throw conflict();
}

async function unused(db: DbClient, row: RecordImage) {
  // Imported attachments identify a provider, not a bucket id. Never guess
  // ownership from a relative path or assume a second bucket is unrelated.
  const [match] = await db.select({ id: attachment.attId }).from(attachment)
    .where(eq(attachment.imageType, row.provider)).limit(1);
  if (match) throw conflict();
}

async function available(db: DbClient, id: number, host: string) {
  const [other] = await db.select({ id: storage.id }).from(storage).where(and(ne(storage.id,id), eq(storage.isDelete,0),
    sql`lower(${storage.domain}) = ${host}`)).limit(1);
  if (other) throw conflict();
}

export function storageDomainForm(container: Container, actor: AdminAuthorityActor, key: string, id: number) {
  return adminReadSnapshot(container, async ({ db }) => {
    const mayDelete = authorize(await loadAdminAuthorityReadActor(db, actor, edit));
    const row = await lookup(db, id);
    eligible(row);
    await unused(db, row);
    const requestId = crypto.randomUUID();
    const action = 'setting/config/storage/';
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { id, title: '修改历史云存储域名', status: true, name: row.name, type: row.provider,
      runtime_authority: false, is_ssl: row.ssl, method: 'POST', action: action + 'domain/' + id,
      rules: [
        { type: 'input', field: 'domain', title: '空间域名', value: row.domain, props: { maxlength: 100 } },
        { type: 'hidden', field: 'revision', value: signature(key, actor, 'domain', [requestId, row]) },
        { type: 'hidden', field: 'request_id', value: requestId },
      ],
      ...(mayDelete ? { removal: { method:'DELETE', action:action + id, request_id:requestId,
        etag:'"' + signature(key, actor, 'delete', [requestId, row]) + '"' } } : {}),
    };
  }).catch(adminAuthorityWriteError);
}

type Revision = { id: number; adminId: number; requestId: string; method: string };

// system_log.action is limited to 255 characters. Even at int32-max id and
// a 100-byte hostname, the sealed prior values and signed receipt fit exactly.
async function archiveKey(secret: string) {
  const bytes = createHmac('sha256', secret).update('storage-history/prior/v1').digest();
  return crypto.subtle.importKey('raw', new Uint8Array(bytes), 'AES-GCM', false, ['encrypt','decrypt']);
}

function associatedData({ id, adminId, requestId, method }: Revision) {
  return new TextEncoder().encode(JSON.stringify([type,id,adminId,requestId,method]));
}

async function sealPrior(secret: string, context: Revision, row: RecordImage) {
  const name = new TextEncoder().encode(row.domain);
  if (name.length > 100) throw conflict();
  const bytes = new Uint8Array(4 + name.length);
  new DataView(bytes.buffer).setInt32(0, row.updated);
  bytes.set(name,4);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name:'AES-GCM', iv, additionalData:associatedData(context) },
    await archiveKey(secret), bytes);
  return Buffer.concat([iv, new Uint8Array(data)]).toString('base64url');
}

// Internal audit recovery only. No HTTP endpoint or runtime storage credential.
export async function readPriorStorageFields(secret: string, context: Revision, action: string) {
  const [version, id, signature, value, ...rest] = action.split(':');
  if (version !== 'v1' || id !== String(context.id) || !/^[0-9a-f]{64}$/u.test(signature)
    || !value || rest.length || value.length > 176) throw conflict();
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length < 32 || bytes.toString('base64url') !== value) throw conflict();
  const data = await crypto.subtle.decrypt({ name:'AES-GCM', iv:new Uint8Array(bytes.subarray(0,12)),
    additionalData:associatedData(context) }, await archiveKey(secret), new Uint8Array(bytes.subarray(12)));
  return { domain:new TextDecoder('utf-8',{fatal:true,ignoreBOM:false}).decode(new Uint8Array(data,4)),
    update_time:new DataView(data).getInt32(0), is_delete:0 };
}

export function changeStorage(container: Container, actor: AdminAuthorityActor, key: string, id: number,
  archiveSecret: string, operation: 'domain' | 'delete', input: Record<string, unknown>) {
  const deleting = operation === 'delete';
  const requestId = normalizeOutRequestKey(input.request_id);
  const { revision, domain } = input;
  if (input.request_id !== requestId || typeof revision !== 'string' || !/^[0-9a-f]{64}$/u.test(revision)
    || Object.keys(input).length !== (deleting ? 2 : 3)
    || (!deleting && (typeof domain !== 'string' || !validHost(domain)))) throw invalid();
  const method = deleting ? 'DELETE' : 'POST', page = deleting ? '删除历史云存储' : '修改历史云存储域名';
  const path = '/setting/config/storage/history/' + requestId;
  const digest = signature(key, actor, 'intent', [operation, id, requestId, revision, domain]);
  const context = {id, adminId:actor.id, requestId, method};
  const receipt = (row: RecordImage, sealed: string) =>
    'v1:' + id + ':' + signature(key, actor, 'saved', [digest, row, sealed]) + ':' + sealed;
  const grant = deleting ? remove : edit;
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live, deleting);
    const before = await lookup(tx, id, true);
    const journal = () => tx.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, path))).limit(2);
    const prior = await journal();
    if (prior.length) {
      const event = prior[0], sealed = event.action.split(':')[3];
      if (prior.length !== 1 || event.adminId !== actor.id || event.page !== page || event.method !== method
        || event.storeId || event.merchantId || !sealed || event.action !== receipt(before, sealed)) throw conflict();
    } else {
      eligible(before);
      if (signature(key, actor, operation, [requestId, before]) !== revision) throw conflict();
      await unused(tx, before);
      const updated = Math.floor(Date.now()/1000);
      const changes = deleting ? { isDelete: 1 } : { domain: domain as string };
      if (!deleting) {
        if (domain === before.domain) throw invalid();
        await available(tx, id, domain as string);
      }
      const sealed = await sealPrior(archiveSecret,context,before);
      const modified = await tx.update(storage).set({ ...changes, updateTime:updated })
        .where(and(eq(storage.id,id), eq(storage.status,0), eq(storage.isDelete,0), sql`xmin::text=${before.version}`))
        .returning({ version: sql<string>`xmin::text` });
      if (modified.length !== 1) throw conflict();
      const expected = { ...before, updated, version: modified[0].version, deleted: deleting ? 1 : 0,
        domain: deleting ? before.domain : domain as string };
      await recordLegacyMutation(tx, { adminId:actor.id, type, page, method, path, action:receipt(expected,sealed) });
      if ((await journal()).length !== 1 || receipt(await lookup(tx,id),sealed) !== receipt(expected,sealed)) throw conflict();
      await unused(tx, before);
      if (!deleting) await available(tx, id, expected.domain);
    }
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant), deleting);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, request_id:requestId, replayed:prior.length !== 0, deleted:deleting, runtime_authority:false };
  }).catch(storageWriteError);
}

export function storageWriteError(error:unknown):never {
    let cause = error;
    for (let depth = 0; depth < 4 && cause && typeof cause === 'object'; depth++) {
      if ('code' in cause && cause.code === '42501') throw new ServiceUnavailableException('历史存储写入权限尚未就绪');
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    throw error;
}

const statusGrant = 'storage_status.manage';
function authorizeStatus(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(statusGrant)
    || !hasAdminPermission(live.keys, 'attachment.manage')))) throw denied();
}

// Status controls eligibility for domain maintenance and retirement. It has
// no authority over ASSETS_BUCKET or the separate uploadType action.
export function storageStatusList(container:Container, actor:AdminAuthorityActor, key:string, page:number) {
  return adminReadSnapshot(container,async ({db})=>{
    authorizeStatus(await loadAdminAuthorityReadActor(db,actor,statusGrant));
    const scope = and(eq(storage.isDelete,0),inArray(storage.type,[2,3,4]));
    const rows = await db.select({...projection(),
      // The page is advisory. Always recheck under locks before writing.
      blocked:sql<string | null>`CASE
        WHEN EXISTS (SELECT FROM ${attachment} a WHERE a.image_type="system_storage"."type") THEN 'references'
        WHEN "system_storage"."status"=1 THEN NULL
        WHEN "system_storage"."domain"='' THEN 'missing_domain'
        WHEN EXISTS (SELECT FROM ${storage} s WHERE s.is_delete=0 AND s.id<>"system_storage"."id"
          AND lower(s.domain)=lower("system_storage"."domain")) THEN 'duplicate_domain'
        WHEN EXISTS (SELECT FROM ${storage} s WHERE s.is_delete=0 AND s.id<>"system_storage"."id"
          AND s.type="system_storage"."type" AND s.status<>0) THEN 'active_peer'
        ELSE NULL END`,
    }).from(storage).where(scope)
      .orderBy(desc(storage.id)).limit(20).offset((page-1)*20);
    const [total] = await db.select({count:sql<number>`count(*)::int`}).from(storage).where(scope);
    const list = rows.map(({blocked,...row})=>{
      if (![0,1].includes(row.active)) throw conflict();
      eligible(row,row.active);
      const next = 1-row.active;
      const request_id = crypto.randomUUID();
      const revision = signature(key,actor,'status',[request_id,row,next]);
      return {id:row.id,type:row.provider,name:row.name,status:row.active,next,blocked,request_id,revision};
    });
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {page,limit:20,count:total.count,list,runtime_authority:false};
  }).catch(adminAuthorityWriteError);
}

async function checkStatusScope(db:DbClient,row:RecordImage,next:number) {
  await unused(db,row);
  if (next !== 1) return;
  if (!row.domain) throw conflict();
  await available(db,row.id,row.domain.toLowerCase());
  const [other] = await db.select({id:storage.id}).from(storage).where(and(ne(storage.id,row.id),
    eq(storage.isDelete,0),eq(storage.type,row.provider),ne(storage.status,0))).limit(1);
  if (other) throw conflict();
}

export function changeStorageStatus(container:Container,actor:AdminAuthorityActor,key:string,id:number,
  requestId:string,revision:string,next:number) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(requestId)
    || !/^[0-9a-f]{64}$/u.test(revision) || ![0,1].includes(next)) throw invalid();
  const path = '/setting/config/storage/history/'+requestId;
  const page = next ? '启用历史云存储记录' : '停用历史云存储记录';
  const receipt = (row:RecordImage,previousTime:number) => {
    const fields = {id,from:1-next,to:next,previousTime};
    return JSON.stringify({...fields,signature:signature(key,actor,'saved-status',[requestId,revision,fields,row])});
  };
  return withAdminAuthorityWriteTx(container,actor,statusGrant,async (tx,live)=>{
    authorizeStatus(live);
    // The common Admin barrier serializes domain edits, deletions and status
    // changes. Keep uploads out of the reference check and lock the provider's
    // existing rows without requiring table-wide UPDATE on the imported catalog.
    await tx.execute(sql`LOCK TABLE ONLY ${attachment} IN SHARE MODE NOWAIT`);
    const before = await lookup(tx,id,true);
    const journal = () => tx.select().from(systemLog).where(and(eq(systemLog.type,type),eq(systemLog.path,path))).limit(2);
    const prior = await journal();
    if (prior.length) {
      const [log] = prior;
      let previousTime:unknown;
      try { previousTime = JSON.parse(log.action).previousTime; } catch { throw conflict(); }
      if (prior.length !== 1 || log.adminId !== actor.id || log.page !== page || log.method !== 'PUT'
        || log.storeId || log.merchantId || before.active !== next || typeof previousTime !== 'number'
        || log.action !== receipt(before,previousTime)) throw conflict();
    } else {
      eligible(before,1-next);
      if (revision !== signature(key,actor,'status',[requestId,before,next])) throw conflict();
      await tx.execute(sql`SELECT count(*) FROM (SELECT id FROM ONLY ${storage}
        WHERE type=${before.provider} ORDER BY id FOR UPDATE NOWAIT) locked`);
      await checkStatusScope(tx,before,next);
      const updated = Math.floor(Date.now()/1000);
      const touched = await tx.update(storage).set({status:next,updateTime:updated})
        .where(and(eq(storage.id,id),eq(storage.status,before.active),eq(storage.isDelete,0),
          sql`xmin::text=${before.version}`)).returning({version:sql<string>`xmin::text`});
      if (touched.length !== 1) throw conflict();
      const expected = {...before,updated,active:next,version:touched[0].version};
      const action = receipt(expected,before.updated);
      await recordLegacyMutation(tx,{adminId:actor.id,type,path,method:'PUT',page,action});
      if ((await journal()).length !== 1 || receipt(await lookup(tx,id),before.updated) !== action) throw conflict();
      await checkStatusScope(tx,expected,next);
    }
    authorizeStatus(await loadAdminAuthorityLiveActor(tx,actor,statusGrant));
    await assertAdminLegacyProductReadDeadline(tx,actor);
    return {id,status:next,request_id:requestId,replayed:prior.length !== 0,runtime_authority:false};
  }).catch(storageWriteError);
}
