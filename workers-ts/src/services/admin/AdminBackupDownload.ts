import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { ApiErrorCode, ApiException, AuthException, ServiceUnavailableException } from '@/utils/errors';
import type { BackupSelection } from '../../../../view/common/backupDownload';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor, adminAuthorityWriteError } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { adminReadSnapshot } from './AdminReadSnapshot';

const permission = 'database_backup_download.manage';
const unavailable = () => new ServiceUnavailableException('加密备份暂不可用');
const denied = () => new AuthException('没有有效的备份下载授权',ApiErrorCode.ERR_AUTH);
const used = () => new ApiException('本次备份下载授权已使用',409);
type ExportEnv = Env & {
  DATABASE_BACKUPS?: Pick<R2Bucket,'get'>;
  ROUTINE_SOURCE_PACKAGES?: Pick<R2Bucket,'get'>;
  DATABASE_BACKUP_EXPORT?: string;
};
function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && ![permission,'database_backups.view','database_catalog.view',
    'system.view'].every(key=>live.keys.has(key)))) throw denied();
}

// The archive operator, independently of the Admin role editor, approves one
// pre-encrypted volume and one recipient. No decryption keys live here.
function approval(env:ExportEnv, actor:AdminAuthorityActor, file:BackupSelection) {
  const raw = env.DATABASE_BACKUP_EXPORT;
  if (!raw || typeof raw !== 'string' || raw.length > 1024) throw unavailable();
  let value: unknown;
  try { value = parseLevelActivationJson(raw); } catch { throw unavailable(); }
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 8) throw unavailable();
  const {id,admin_id,name,size,uploaded_at,sha256,issued_at,expires_at} = value as Record<string,unknown>;
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id)
    || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(sha256)
    || typeof issued_at !== 'number' || typeof expires_at !== 'number'
    || !Number.isSafeInteger(issued_at) || !Number.isSafeInteger(expires_at) || expires_at-issued_at > 900) throw unavailable();
  const now = Math.floor(Date.now()/1000);
  if (admin_id !== actor.id || name !== file.name || size !== file.size || uploaded_at !== file.uploaded_at
    || issued_at < file.uploaded_at || now < issued_at || now >= expires_at) throw denied();
  return {id,sha256,raw};
}

async function readVolume(bucket:Pick<R2Bucket,'get'>, file:BackupSelection, sha256:string, signal:AbortSignal) {
  const key = 'database-backups/' + file.name;
  const result = await bucket.get(key);
  if (!result) throw unavailable();
  const reader = result.body.getReader();
  const cancel = () => { void reader.cancel().catch(()=>undefined); };
  signal.addEventListener('abort',cancel,{once:true});
  try {
    if (signal.aborted || result.key !== key || result.size !== file.size || result.range
      || Math.floor(result.uploaded.getTime()/1000) !== file.uploaded_at) throw unavailable();
    const bytes = new Uint8Array(file.size);
    let offset = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (!chunk.value.byteLength || chunk.value.byteLength > file.size-offset) throw unavailable();
      bytes.set(chunk.value,offset);
      offset += chunk.value.byteLength;
    }
    // Catch accidental plaintext. The trusted digest binds the actual file,
    // the format marker alone cannot establish encryption or the recipient.
    if (signal.aborted || offset !== file.size || !new TextDecoder().decode(bytes.subarray(0,32)).startsWith('age-encryption.org/v1\n-> ')
      || createHash('sha256').update(bytes).digest('hex') !== sha256) throw unavailable();
    return bytes;
  } catch {
    cancel();
    throw unavailable();
  } finally {
    signal.removeEventListener('abort',cancel);
    reader.releaseLock();
  }
}

export async function downloadBackup(container:Container,actor:AdminAuthorityActor,env:ExportEnv,file:BackupSelection) {
  const receipts = (db:DbClient,path:string) => db.select({action:systemLog.action}).from(systemLog)
    .where(and(eq(systemLog.path,path),eq(systemLog.type,'backup_download'))).limit(2);
  const grant = await adminReadSnapshot(container,async ({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,permission));
    await assertAdminLegacyProductReadDeadline(db,actor);
    const decision = approval(env,actor,file);
    const path = '/adminapi/backup/download/' + decision.id;
    if ((await receipts(db,path)).length) throw used();
    return {...decision,path};
  }).catch(adminAuthorityWriteError);
  const {path} = grant;
  const bucket = env.DATABASE_BACKUPS;
  if (!bucket || typeof bucket.get !== 'function' || bucket === env.ASSETS_BUCKET
    || bucket === env.ROUTINE_SOURCE_PACKAGES) throw unavailable();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = await Promise.race([readVolume(bucket,file,grant.sha256,controller.signal),new Promise<never>((_,reject)=>{
      timer = setTimeout(()=>{controller.abort();reject(unavailable());},15000);
    })]);
  } catch { throw unavailable(); }
  finally { clearTimeout(timer); }

  // The shared Admin write gate serializes final authorization and consumption.
  // A disconnected response still consumes the grant after commit.
  await withAdminAuthorityWriteTx(container,actor,permission,async (tx,live)=>{
    authorize(live);
    if (approval(env,actor,file).raw !== grant.raw || env.DATABASE_BACKUPS !== bucket) throw denied();
    if ((await receipts(tx,path)).length) throw used();
    const action = JSON.stringify({bytes:file.size,sha256:grant.sha256});
    await recordLegacyMutation(tx,{adminId:actor.id,type:'backup_download',path,method:'GET',page:'下载加密备份',action});
    const saved = await receipts(tx,path);
    if (saved.length !== 1 || saved[0].action !== action) throw unavailable();
    authorize(await loadAdminAuthorityLiveActor(tx,actor,permission));
    await assertAdminLegacyProductReadDeadline(tx,actor);
    if (approval(env,actor,file).raw !== grant.raw) throw denied();
  });
  return {bytes,sha256:grant.sha256};
}
