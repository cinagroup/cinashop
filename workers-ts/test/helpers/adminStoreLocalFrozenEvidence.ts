/** Local-only historical log relocation. This tracks only paths/sizes/hash
 * metadata; no old log, private evidence or PHP source is copied or published.
 * An ordinary clean CI checkout without the original local files fails closed. */
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { decodeMembershipAuditBytes } from './membershipAuditReaderSourceBinding';

interface Member { file:string; bytes:number; sha256:string }
interface Proof { schema:string; canonicalRoot:string; boundary:string; members:Member[] }
const sha=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
const canonicalRoot='/home/cina/cinagroup/cinashop';
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/admin-store-local-frozen-evidence-20261204.json'));
if(sha(raw)!=='b7048ff7511258d07e097f25026cade2f52139f35c3ebbb8b50c63918cfaa827')throw Error('Admin Store local frozen-evidence fixture differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as Proof;
const digest=sha(JSON.stringify(proof));
function immutable<T>(value:T):T {if(value&&typeof value==='object'){for(const child of Object.values(value))immutable(child);Object.freeze(value);}return value;}
function inventory(candidate:Proof){
  if(sha(JSON.stringify(candidate))!==digest||candidate.schema!=='admin-store-local-frozen-evidence/v1'||candidate.canonicalRoot!==canonicalRoot
    ||candidate.members.length!==150||new Set(candidate.members.map(r=>r.file)).size!==150)throw Error('Admin Store frozen-evidence inventory differs');
  for(const row of candidate.members)if(!row.file.startsWith('workers-ts/audit/')||!row.file.endsWith('.log')
    ||relative(canonicalRoot,resolve(canonicalRoot,row.file))!==row.file||!Number.isSafeInteger(row.bytes)||row.bytes<0||!/^[a-f0-9]{64}$/u.test(row.sha256))
    throw Error('Admin Store frozen-evidence member scope differs');
}
inventory(proof);export const adminStoreLocalFrozenEvidence=immutable(proof);
export const isAdminStoreLocalFrozenEvidence=(file:string):boolean=>proof.members.some(row=>row.file===file);
export function readAdminStoreLocalFrozenEvidence(file:string,expectedSha256:string,candidate=adminStoreLocalFrozenEvidence):Buffer{
  inventory(candidate);const row=candidate.members.find(item=>item.file===file);
  if(!row||row.sha256!==expectedSha256)throw Error('Admin Store frozen-evidence member absent or digest differs');
  const physical=resolve(canonicalRoot,row.file);
  // Require the original exact path and a regular, non-symlink file, including
  // every ancestor's canonical spelling. ENOENT is deliberately not tolerated.
  if(relative(canonicalRoot,physical)!==row.file||!lstatSync(physical).isFile()||lstatSync(physical).isSymbolicLink()||realpathSync(physical)!==physical)
    throw Error('Admin Store frozen-evidence member is not its canonical regular file');
  const bytes=readFileSync(physical);
  if(bytes.byteLength!==row.bytes||sha(bytes)!==row.sha256)throw Error('Admin Store frozen-evidence member bytes differ');
  return bytes;
}

/** Apply the Store reader's local relocation only to the pinned 150 logs.
 * A present worktree file takes precedence and must independently match. */
export function readCheckedLocalFrozenLog(file:string,expectedSha256:string):Buffer {
  const row=adminStoreLocalFrozenEvidence.members.find(member=>member.file===file);
  if(!row||row.sha256!==expectedSha256)throw Error('Frozen log identity differs');
  const logical=resolve(import.meta.dirname,'../../..',file);
  let stat:ReturnType<typeof lstatSync>;
  try{stat=lstatSync(logical);}
  catch(error){
    if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
    return readAdminStoreLocalFrozenEvidence(file,expectedSha256);
  }
  if(!stat.isFile()||stat.isSymbolicLink()||realpathSync(logical)!==logical)
    throw Error('Frozen log must be a regular file at its exact logical path');
  const bytes=readFileSync(logical);
  if(bytes.byteLength!==row.bytes||sha(bytes)!==expectedSha256)throw Error('Frozen log bytes differ');
  return bytes;
}
