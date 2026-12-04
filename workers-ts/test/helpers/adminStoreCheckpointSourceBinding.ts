/** Closed test-only inverse of five complete checkpoint author inputs. This
 * is the older App/Staff/Store view, not the checkpoint or runtime reader. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMembershipAuditBytes } from './membershipAuditReaderSourceBinding';

interface Image { bytes: number; sha256: string; gitBlobSha1: string }
interface Edit { start: number; removeBytes: number; removeSha256: string; restoreUtf8: string }
interface Row { file: string; stage: string; current: Image; predecessor: Image;
  currentOrigin: { commit: string; file: string; gitBlob: string }; predecessorOrigin: Record<string,string>; inverseEdits: Edit[] }
interface Proof { schema: string; stage: string; sources: Row[] }
const files = ['workers-ts/scripts/run-local-finance-postgres.mjs','workers-ts/src/migrations/auditRuntimeBusinessPrivileges.ts',
  'workers-ts/vitest.config.ts','workers-ts/src/services/order/StoreOrderCreateService.ts','workers-ts/test/helpers/refundRuntimeFixture.ts'];
const stage = 'after existing checkpoint accepted author reader, before old App/Staff/Store transforms';
const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const blob = (value: Uint8Array) => createHash('sha1').update(`blob ${value.byteLength}\0`).update(value).digest('hex');
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/admin-store-checkpoint-author-predecessors-20261204.json'));
if(sha(raw)!=='fc7a972209b3f5227ad4b72d8c69a0ed1841f2351f32c75bfffb8f712f1d64e6')throw Error('Admin Store checkpoint predecessor fixture differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as Proof;
const canonical=sha(JSON.stringify(proof));
function immutable<T>(value:T):T {
  if(value&&typeof value==='object'){for(const child of Object.values(value))immutable(child);Object.freeze(value);}return value;
}
function inventory(candidate:Proof){
  if(sha(JSON.stringify(candidate))!==canonical || candidate.schema!=='admin-store-checkpoint-author-predecessors/v1'
    ||candidate.stage!==stage||JSON.stringify(candidate.sources.map(row=>row.file))!==JSON.stringify(files))throw Error('Admin Store checkpoint predecessor inventory differs');
  for(const row of candidate.sources){
    if(row.stage!==stage||row.currentOrigin.file!==row.file||row.currentOrigin.gitBlob!==row.current.gitBlobSha1
      ||!/^[a-f0-9]{40}$/u.test(row.currentOrigin.commit)||!row.inverseEdits.length||row.current.sha256===row.predecessor.sha256)
      throw Error('Admin Store checkpoint predecessor origin differs');
    for(const image of [row.current,row.predecessor])if(!Number.isSafeInteger(image.bytes)||image.bytes<1
      ||!/^[a-f0-9]{64}$/u.test(image.sha256)||!/^[a-f0-9]{40}$/u.test(image.gitBlobSha1))throw Error('Admin Store checkpoint source image differs');
  }
}
inventory(proof);
export const adminStoreCheckpointSourceBinding=immutable(proof);
const matches=(bytes:Uint8Array,image:Image)=>bytes.byteLength===image.bytes&&sha(bytes)===image.sha256&&blob(bytes)===image.gitBlobSha1;
export const isAdminStoreCheckpointHistoricalSource=(file:string):boolean=>files.includes(file);
export function reverseAdminStoreCheckpointSource(file:string,source:string,candidate=adminStoreCheckpointSourceBinding):string {
  inventory(candidate);const row=candidate.sources.find(item=>item.file===file);
  if(!row)throw Error('Admin Store checkpoint predecessor source absent');
  const current=Buffer.from(source,'utf8');
  if(!matches(current,row.current))throw Error('Admin Store checkpoint complete current source differs');
  const chunks:Buffer[]=[];let cursor=0;
  for(const edit of row.inverseEdits){
    const {start,removeBytes,removeSha256,restoreUtf8}=edit;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(removeBytes)||start<cursor||removeBytes<0||start+removeBytes>current.length
      ||sha(current.subarray(start,start+removeBytes))!==removeSha256||typeof restoreUtf8!=='string'||removeBytes===0&&!restoreUtf8)
      throw Error('Admin Store checkpoint exact inverse bytes differ');
    chunks.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));cursor=start+removeBytes;
  }
  chunks.push(current.subarray(cursor));const previous=Buffer.concat(chunks);
  if(!matches(previous,row.predecessor))throw Error('Admin Store checkpoint complete predecessor differs');
  return decodeMembershipAuditBytes(previous);
}
