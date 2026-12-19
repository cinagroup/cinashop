/** Closed test-only inverse of complete checkpoint author inputs. This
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
// The accepted d715da71 checkpoint also extended the pricing audit after
// the supplier label port. Restore the original 2026-10-27 App input before
// the existing supplier label inverse. No runtime migration reads this view.
const pricingFile='workers-ts/src/migrations/checkoutPricingLock.ts';
function reversePricingAudit(source:string):string {
  const bytes=Buffer.from(source,'utf8');
  if(!matches(bytes,{bytes:12456,sha256:'09fc1d2d06075a74f153010bacc3abebd972d044f678c22f1e63d619cde430e3',
    gitBlobSha1:'976eacd4c6bd8817bd385bdf54fe8e8edd8d68b4'})||decodeMembershipAuditBytes(bytes)!==source)
    throw Error('Pricing audit complete checkpoint source differs');
  const previous=Buffer.concat([
    bytes.subarray(0,619),bytes.subarray(701,4893),bytes.subarray(5691,6042),
    Buffer.from('  // An explicit new scope alone can admit these two mature NOLOGIN routines.\n'),
    bytes.subarray(6271,6427),
    Buffer.from("  const productCatalog=ordinaryScope?await(await import('./runCustomerProductCatalogLock')).customerProductCatalogLockReadiness(tx,schema):null;\n"+
      "  const userCatalog=ordinaryScope?await(await import('./runCustomerUserCatalogLock')).customerUserCatalogLockReadiness(tx,schema):null;\n"),
    bytes.subarray(6797,11497),
    Buffer.from('      && (!ordinaryScope || (productCatalog?.ready===true&&userCatalog?.ready===true)),\n'),
    bytes.subarray(11585),
  ]);
  if(!matches(previous,{bytes:11336,sha256:'1093c07986e57746a488b80577d50a0a5bcbd3af6dbfb6cdb42b5875373c93fb',
    gitBlobSha1:'ea4e644e91f142ae11ccec64770d71ad65ef5be6'}))throw Error('Pricing audit complete supplier label source differs');
  return decodeMembershipAuditBytes(previous);
}
interface ObservedInverse {
  current:Image;predecessor:Image;
  inverseEdits:{offset:number;afterBytes:number;beforeUtf8:string}[];
}
// Shared with the App digest reader so both views verify the same bytes.
export function applyObservedInverse(native:Uint8Array,row:ObservedInverse,label:string):Buffer{
 if(!matches(native,row.current))throw Error('App '+label+' complete current source differs');
 const parts:Uint8Array[]=[];
 let cursor=0;
 for(const {offset,afterBytes,beforeUtf8} of row.inverseEdits){
  if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(afterBytes)||offset<cursor||afterBytes<0
    ||offset+afterBytes>native.length||(!afterBytes&&!beforeUtf8))
   throw Error('App '+label+' inverse boundaries differ');
  parts.push(native.subarray(cursor,offset),Buffer.from(beforeUtf8));
  cursor=offset+afterBytes;
 }
 const predecessor=Buffer.concat([...parts,native.subarray(cursor)]);
 if(!matches(predecessor,row.predecessor))throw Error('App '+label+' complete predecessor source differs');
 return predecessor;
}
// 08ad0c49 added optimistic locking to the store service and its HTTP tests.
// Bind these exact two App inverses separately from unrelated route additions.
const storeOperations=JSON.parse(decodeMembershipAuditBytes(readFileSync(resolve(import.meta.dirname,
  '../fixtures/app-legacy-operations-predecessors-20261211.json')))) as {
  predecessorCommit:string;predecessorTree:string;members:(ObservedInverse&{file:string;index:number})[];
};
const storeRows=immutable(storeOperations.members.filter(({index})=>index===3265||index===4175));
if(storeOperations.predecessorCommit!=='ed9f12727f793abb7ced65de568c4eb1f739dde0'
  ||storeOperations.predecessorTree!=='730350879f2defda205f37cd765ea88b9aaa7a80'
  ||sha(JSON.stringify(storeRows))!=='34c07570bdcbb853cd2291dd3ae78ebdab65adfe8962944f96d34ceb5819f349')
  throw Error('Store directory historical input scope differs');
export const isAdminStoreCheckpointHistoricalSource=(file:string):boolean=>
  file===pricingFile||files.includes(file)||storeRows.some(row=>row.file===file);
export function reverseAdminStoreCheckpointSource(file:string,source:string,candidate=adminStoreCheckpointSourceBinding):string {
  inventory(candidate);
  if(file===pricingFile)return reversePricingAudit(source);
  const store=storeRows.find(row=>row.file===file);
  if(store)return decodeMembershipAuditBytes(applyObservedInverse(Buffer.from(source,'utf8'),store,'store directory'));
  const row=candidate.sources.find(item=>item.file===file);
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
