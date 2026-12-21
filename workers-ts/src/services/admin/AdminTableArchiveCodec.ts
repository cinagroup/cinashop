import { createHash } from 'node:crypto';
import { CompactEncrypt, compactDecrypt } from 'jose';
import type { Env } from '@/env';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { validBackupSelection,type BackupSelection } from '../../../../view/common/backupDownload';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { eligible } from '../../../../view/common/tableArchive';
import { maximumBytes, maximumRows, unavailable, type ArchiveRows } from './AdminArchiveRows';

export type ArchiveEnv=Env & {
  DATABASE_TABLE_ARCHIVE_KEY?:string;
  DATABASE_BACKUP_CREATE?:string;
  DATABASE_BACKUP_IMPORT?:string;
  DATABASE_BACKUPS?:Pick<R2Bucket,'get'|'put'|'list'>;
  ROUTINE_SOURCE_PACKAGES?:Pick<R2Bucket,'get'|'list'>;
};
export type ArchiveFile=BackupSelection & {sha256:string;version:string};
export type Command={table:string;approval_id:string;name:string;file?:BackupSelection};
export type Action='backup'|'import';
const hashPattern=/^[a-f0-9]{64}$/u;
const format='cinashop-table-v1';
const epoch=()=>Math.floor(Date.now()/1000);
export const hash=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
export const invalid=()=>new ValidateException('单表备份操作或审批号无效');
const denied=()=>new AuthException('没有有效的单表备份审批',ApiErrorCode.ERR_AUTH);
function archiveName(name:unknown):name is string {
  return typeof name==='string' && name.endsWith('.backup') && validBackupSelection({name,size:128,uploaded_at:1});
}
function isFile(value:unknown):value is ArchiveFile {
  if (!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).length!==5) return false;
  const file=value as ArchiveFile;
  return validBackupSelection(file) && archiveName(file.name) && typeof file.sha256==='string'
    && hashPattern.test(file.sha256) && typeof file.version==='string' && /^[A-Za-z0-9_-]{1,128}$/u.test(file.version);
}

export function parseArchiveCommand(body:Record<string,unknown>,action:Action):Command {
  const {table,approval_id,name}=body;
  if (typeof table!=='string' || !eligible(table) || !archiveName(name) || typeof approval_id!=='string'
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/u.test(approval_id)
    || Object.keys(body).length!==(action==='backup'?3:5)) throw invalid();
  if (action==='backup') return {table,approval_id,name};
  const file={name,size:body.size as number,uploaded_at:body.uploaded_at as number};
  if (!validBackupSelection(file)) throw invalid();
  return {table,approval_id,name,file};
}
export function archiveAuthority(env:ArchiveEnv,actor:number,input:Command,action:Action) {
  const raw=action==='backup'?env.DATABASE_BACKUP_CREATE:env.DATABASE_BACKUP_IMPORT;
  const secret=env.DATABASE_TABLE_ARCHIVE_KEY,bucket=env.DATABASE_BACKUPS;
  if (!raw || typeof raw!=='string' || raw.length>2048 || typeof secret!=='string' || !/^[a-zA-Z0-9_-]{43}$/u.test(secret)
    || !bucket || bucket===env.ASSETS_BUCKET || bucket===env.ROUTINE_SOURCE_PACKAGES
    || typeof bucket.get!=='function' || (action==='backup' && (typeof bucket.put!=='function' || typeof bucket.list!=='function')))
    throw unavailable();
  const key=Buffer.from(secret,'base64url');
  if (key.length!==32 || key.toString('base64url')!==secret || new Set(key).size<2) throw unavailable();
  let grant:Record<string,unknown>;
  try { grant=parseLevelActivationJson(raw) as Record<string,unknown>; } catch {throw unavailable();}
  if (!grant || typeof grant!=='object' || Array.isArray(grant) || Object.keys(grant).length!==(action==='backup'?10:12))
    throw unavailable();
  const {id,admin_id,table,name,database,oid,key_sha256,issued_at,expires_at,source,rollback}=grant;
  if (id!==input.approval_id || admin_id!==actor || table!==input.table || name!==input.name || grant.action!==action
    || typeof database!=='string' || !database || database.length>63 || typeof oid!=='number' || !Number.isSafeInteger(oid)
    || oid<=0 || key_sha256!==hash(key) || typeof issued_at!=='number' || typeof expires_at!=='number'
    || !Number.isSafeInteger(issued_at) || !Number.isSafeInteger(expires_at)
    || issued_at>epoch() || expires_at<=epoch() || expires_at-issued_at>900) throw denied();
  const approval={key,bucket,fingerprint:hash(raw),database,oid,issued_at};
  if (action==='backup') return {...approval,volumes:null};
  if (!isFile(source) || !isFile(rollback) || source.name!==input.name || source.uploaded_at!==input.file?.uploaded_at
    || source.size!==input.file.size || source.name===rollback.name || source.sha256===rollback.sha256
    || source.uploaded_at>rollback.uploaded_at || rollback.uploaded_at>issued_at) throw denied();
  return {...approval,volumes:{source,rollback}};
}

export async function seal(key:Uint8Array,name:string,table:string,image:ArchiveRows) {
  const bytes=new TextEncoder().encode(JSON.stringify({format,name,table,...image}));
  if (bytes.length>9*1024*1024) throw unavailable();
  try {
    const jwe=await new CompactEncrypt(bytes).setProtectedHeader({alg:'dir',enc:'A256GCM',typ:format}).encrypt(key);
    return new TextEncoder().encode(jwe);
  } finally {bytes.fill(0);}
}
export async function unseal(key:Uint8Array,name:string,table:string,bytes:Uint8Array):Promise<ArchiveRows> {
  const {plaintext,protectedHeader:h}=await compactDecrypt(bytes,key,{
    keyManagementAlgorithms:['dir'],contentEncryptionAlgorithms:['A256GCM'],
  });
  try {
    if (h.typ!==format || Object.keys(h).length!==3 || plaintext.length>9*1024*1024) throw unavailable();
    const data=parseLevelActivationJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(plaintext)) as Record<string,unknown>;
    if (!data || typeof data!=='object' || Object.keys(data).length!==6 || data.format!==format || data.name!==name
      || data.table!==table || typeof data.schema!=='string' || data.schema.length>32768
      || typeof data.rows!=='string' || new TextEncoder().encode(data.rows).length>maximumBytes
      || typeof data.count!=='number' || !Number.isSafeInteger(data.count) || data.count<0 || data.count>maximumRows)
      throw unavailable();
    const rows:unknown=JSON.parse(data.rows);
    if (!Array.isArray(rows) || rows.length!==data.count || !rows.every(row=>typeof row==='string')) throw unavailable();
    return {schema:data.schema,rows:data.rows,count:data.count};
  } finally { plaintext.fill(0); }
}
