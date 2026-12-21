import { createHash } from 'node:crypto';
import type { BackupSelection } from '../../../../view/common/backupDownload';
import { AuthException, ApiErrorCode, ServiceUnavailableException } from '@/utils/errors';
import { parseLevelActivationJson } from './AdminLevelActivationInput';

const unavailable = () => new ServiceUnavailableException('加密备份暂不可用');
const denied = () => new AuthException('没有有效的备份操作授权',ApiErrorCode.ERR_AUTH);

export function volumeApproval(raw: string | undefined, admin: number, file: BackupSelection, operation: 'export' | 'erase') {
  if (!raw || typeof raw !== 'string' || raw.length > 1024) throw unavailable();
  let value: unknown;
  try { value = parseLevelActivationJson(raw); } catch { throw unavailable(); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw unavailable();
  const tableArchive = Object.hasOwn(value,'format');
  if (tableArchive && ((value as Record<string,unknown>).format!=='cinashop-table-v1' || !file.name.endsWith('.backup')))
    throw unavailable();
  if (Object.keys(value).length !== (operation === 'erase' ? 10 : 8) + Number(tableArchive)) throw unavailable();
  const {id,admin_id,name,size,uploaded_at,sha256,issued_at,expires_at} = value as Record<string,unknown>;
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id)
    || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(sha256)
    || typeof issued_at !== 'number' || typeof expires_at !== 'number'
    || !Number.isSafeInteger(issued_at) || !Number.isSafeInteger(expires_at) || expires_at-issued_at > 900) throw unavailable();
  const now = Math.floor(Date.now()/1000);
  if (admin_id !== admin || name !== file.name || size !== file.size || uploaded_at !== file.uploaded_at
    || issued_at < file.uploaded_at || now < issued_at || now >= expires_at) throw denied();
  const {action, version} = value as Record<string,unknown>;
  if (operation === 'erase' && (action !== 'erase-volume' || typeof version !== 'string'
    || !/^[a-zA-Z0-9_-]{1,128}$/u.test(version))) throw unavailable();
  return {id,sha256,raw,version,tableArchive};
}

async function readVolume(bucket:Pick<R2Bucket,'get'>, file:BackupSelection, sha256:string, signal:AbortSignal,tableArchive:boolean) {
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
    const validMarker=tableArchive ? isTableVolume(bytes) :
      new TextDecoder().decode(bytes.subarray(0,32)).startsWith('age-encryption.org/v1\n-> ');
    if (signal.aborted || offset !== file.size || !validMarker
      || createHash('sha256').update(bytes).digest('hex') !== sha256) throw unavailable();
    return {bytes,etag:result.etag,version:result.version};
  } catch {
    cancel();
    throw unavailable();
  } finally {
    signal.removeEventListener('abort',cancel);
    reader.releaseLock();
  }
}

export async function verifiedVolume(bucket: Pick<R2Bucket,'get'>, file: BackupSelection, sha256: string, tableArchive=false) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([readVolume(bucket,file,sha256,controller.signal,tableArchive),new Promise<never>((_,reject)=>{
      timer = setTimeout(()=>{controller.abort();reject(unavailable());},15000);
    })]);
  } catch { throw unavailable(); }
  finally { clearTimeout(timer); }
}

// A JWE marker requires an explicit format grant plus the pinned digest.
function isTableVolume(bytes:Uint8Array) {
  const value=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const header=Buffer.from(JSON.stringify({alg:'dir',enc:'A256GCM',typ:'cinashop-table-v1'})).toString('base64url');
  const start=header.length+2;
  return value.startsWith(header+'..') && value[start+16]==='.' && value.at(-23)==='.'
    && [value.slice(start,start+16),value.slice(start+17,-23),value.slice(-22)]
      .every(part=>/^[a-zA-Z0-9_-]+$/u.test(part));
}
