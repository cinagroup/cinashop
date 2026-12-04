/** Metadata-only historical App source port. It consumes exact staged source
 * bytes and uses only authenticated spans of the original immutable App proof
 * already in the repository. No raw historical source is duplicated here. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeMembershipAuditBytes} from './membershipAuditReaderSourceBinding';

interface Image {bytes:number;sha256:string;gitBlobSha1:string}
type Stage='native'|'checkpoint'|'beforeApp'|'appCurrent'|'appPredecessor';
interface Edit {start:number;removeBytes:number;removeSha256:string;targetStart:number;targetBytes:number;targetSha256:string}
interface Source extends Record<Stage,Image> {
 file:string;nativeEqualsCheckpoint:boolean;checkpointExtraHistoricalStoreLayer:boolean;inverseEditCount:number;metadataOnly:Edit[];
}
interface Metadata {schema:string;baseCommit:string;baseTree:string;originalAppProofSha256:string;sources:Source[]}
interface OriginalEdit {after_line:number;before_line?:number;after_source:string;before_source:string}
interface OriginalMember {file:string;after_sha256:string;before_sha256:string;edits:readonly OriginalEdit[]}
interface OriginalCatalog {sources:readonly OriginalMember[]}
const scope=[
 ['view/uniapp-ts/scripts/order-detail-lifecycle.test.cjs',2,false],
 ['view/uniapp-ts/src/pages/order/detail.vue',13,false],
 ['workers-ts/scripts/run-local-finance-postgres.mjs',0,true],
 ['workers-ts/src/migrations/auditRuntimeBusinessPrivileges.ts',0,true],
 ['workers-ts/src/migrations/orderPromotionGiftReceipt.ts',4,false],
] as const;
const sha=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
const blob=(bytes:Uint8Array)=>createHash('sha1').update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex');
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-changed-source-predecessors-20261204.json'));
if(sha(raw)!=='e7f994f5d423a2ab955b3d2145ae7f78e1f848aebf1249120ef438e1bcc3baf3')
 throw Error('App changed-source immutable metadata differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as Metadata;
const canonical=sha(JSON.stringify(proof));
function immutable<T>(value:T):T {
 if(value&&typeof value==='object'){for(const child of Object.values(value))immutable(child);Object.freeze(value);}
 return value;
}
function inventory(candidate:Metadata):void {
 if(sha(JSON.stringify(candidate))!==canonical||candidate.schema!=='app-changed-source-predecessors/v1'
  ||candidate.baseCommit!=='926a3c15ddc55634362e909daf7feb57e951d3a3'
  ||candidate.baseTree!=='feaea028ee8aaf6fa3191cace054e31e3892bf65'
  ||candidate.originalAppProofSha256!=='2b7be99b30a9e637f93656e89cea53e7fde7c36c9c19dd626ec5b4259a323c8d'
  ||candidate.sources.length!==scope.length||new Set(candidate.sources.map(row=>row.file)).size!==scope.length)
  throw Error('App changed-source exact metadata inventory differs');
 for(const [index,row]of candidate.sources.entries()){
  const [file,count,storeStage]=scope[index]!;
  if(row.file!==file||row.inverseEditCount!==count||row.metadataOnly.length!==count||row.checkpointExtraHistoricalStoreLayer!==storeStage)
   throw Error('App changed-source exact scope differs');
  for(const image of [row.native,row.checkpoint,row.beforeApp,row.appCurrent,row.appPredecessor]){
   if(!Number.isSafeInteger(image.bytes)||image.bytes<1||!/^[a-f0-9]{64}$/u.test(image.sha256)||!/^[a-f0-9]{40}$/u.test(image.gitBlobSha1))
    throw Error('App changed-source exact image metadata differs');
  }
  if(row.nativeEqualsCheckpoint!==(JSON.stringify(row.native)===JSON.stringify(row.checkpoint))
    ||(count===0)!==(JSON.stringify(row.beforeApp)===JSON.stringify(row.appCurrent)))
   throw Error('App changed-source stage identity differs');
 }
}
inventory(proof);
export const appChangedSourcePredecessorProof=immutable(proof);
export const isAppChangedHistoricalSource=(file:string):boolean=>proof.sources.some(row=>row.file===file);
function selected(file:string,candidate:Metadata):Source {
 inventory(candidate);
 const row=candidate.sources.find(item=>item.file===file);
 if(!row)throw Error('App changed-source file not in exact scope');
 return row;
}
function matches(source:Uint8Array,expected:Image):boolean {
 return source.byteLength===expected.bytes&&sha(source)===expected.sha256&&blob(source)===expected.gitBlobSha1;
}
export function verifyAppChangedSourceImage(file:string,stage:Stage,source:string|Uint8Array,candidate=appChangedSourcePredecessorProof):void {
 const row=selected(file,candidate),bytes=typeof source==='string'?Buffer.from(source,'utf8'):source;
 if(!matches(bytes,row[stage]))throw Error('App changed-source complete stage image differs: '+stage);
}
export function projectAppChangedSourceCurrent(file:string,source:string,original:OriginalCatalog,candidate=appChangedSourcePredecessorProof):string {
 const row=selected(file,candidate),current=Buffer.from(source,'utf8');
 if(!matches(current,row.beforeApp))throw Error('App changed-source complete effective current source differs');
 decodeMembershipAuditBytes(current);
 const originalRows=original.sources.filter(item=>item.file===file),member=originalRows[0],edit=member?.edits[0];
 if(originalRows.length!==1||!member||!edit||member.edits.length!==1
  ||edit.after_line!==1||edit.before_line!==1||member.after_sha256!==row.appCurrent.sha256||member.before_sha256!==row.appPredecessor.sha256
  ||typeof edit.after_source!=='string'||typeof edit.before_source!=='string')
  throw Error('App changed-source original whole proof member differs');
 const target=Buffer.from(edit.after_source,'utf8'),predecessor=Buffer.from(edit.before_source,'utf8');
 if(!matches(target,row.appCurrent)||!matches(predecessor,row.appPredecessor))
  throw Error('App changed-source original whole proof image differs');
 decodeMembershipAuditBytes(target);decodeMembershipAuditBytes(predecessor);
 let cursor=0,targetCursor=0;const parts:Buffer[]=[];
 for(const op of row.metadataOnly){
  const {start,removeBytes,removeSha256,targetStart,targetBytes,targetSha256}=op;
  if(![start,removeBytes,targetStart,targetBytes].every(Number.isSafeInteger)||start<cursor||targetStart<targetCursor
   ||removeBytes<0||targetBytes<0||start+removeBytes>current.length||targetStart+targetBytes>target.length||(removeBytes===0&&targetBytes===0)
   ||sha(current.subarray(start,start+removeBytes))!==removeSha256||sha(target.subarray(targetStart,targetStart+targetBytes))!==targetSha256)
   throw Error('App changed-source exact metadata segment differs');
  parts.push(current.subarray(cursor,start),target.subarray(targetStart,targetStart+targetBytes));
  cursor=start+removeBytes;targetCursor=targetStart+targetBytes;
 }
 parts.push(current.subarray(cursor));
 const restored=Buffer.concat(parts);
 if(!matches(restored,row.appCurrent)||!restored.equals(target))throw Error('App changed-source complete historical current source differs');
 return decodeMembershipAuditBytes(restored);
}
