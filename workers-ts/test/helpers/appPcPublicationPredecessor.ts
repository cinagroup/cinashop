/** Test-only removal of one exact later publication append. The original
 * accepted/validation document proof and its predecessor port remain intact.
 * Only metadata is new; no old document or source content is duplicated. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeMembershipAuditBytes} from './membershipAuditReaderSourceBinding';

interface Image {bytes:number;sha256:string;gitBlobSha1:string}
type Stage='native'|'checkpoint'|'accepted'|'validation';
interface DocumentImage extends Record<Stage,Image> {file:string}
interface Metadata {schema:string;baseCommit:string;baseTree:string;checkpointCommit:string;originalAppProofSha256:string;commonTail:Image;sources:DocumentImage[]}
interface OriginalPublicationMember {
 file:string;accepted_sha256:string;validation_sha256:string;accepted_source:string;validation_source:string;
}
interface OriginalPublicationCatalog {predecessor_publication:readonly OriginalPublicationMember[]}
const scope=['MIGRATION_AUDIT.md','MIGRATION_CHECKLIST.md'] as const;
const sha=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
const blob=(bytes:Uint8Array)=>createHash('sha1').update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex');
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-pc-publication-predecessors-20261204.json'));
if(sha(raw)!=='cb1a87f750801cb8117bc5f4c7887d36d974de03b02f7b80c88d79b0b383766b')
 throw Error('App PC publication immutable metadata differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as Metadata;
const canonical=sha(JSON.stringify(proof));
function immutable<T>(value:T):T {
 if(value&&typeof value==='object'){for(const child of Object.values(value))immutable(child);Object.freeze(value);}
 return value;
}
function inventory(candidate:Metadata):void {
 if(sha(JSON.stringify(candidate))!==canonical||candidate.schema!=='app-pc-publication-predecessors/v1'
  ||candidate.baseCommit!=='b6a1502280f262e5442aea52a40ae9a409436dfd'
  ||candidate.baseTree!=='2090cac0a2cb6de052a87961ca0380cb59a4204a'
  ||candidate.checkpointCommit!=='d715da71abf6ce6f3dba6f2ee1b57e143744ebe3'
  ||candidate.originalAppProofSha256!=='2b7be99b30a9e637f93656e89cea53e7fde7c36c9c19dd626ec5b4259a323c8d'
  ||candidate.sources.length!==scope.length||new Set(candidate.sources.map(row=>row.file)).size!==scope.length
  ||candidate.commonTail.bytes!==675||candidate.commonTail.sha256!=='15430f133acf01a81ba49a33a6782bad5cba279af28df83e594c5d9bd0ab8fd5'
  ||candidate.commonTail.gitBlobSha1!=='9a0e665163e298b99c8ed7c498408554faef3a1a')
  throw Error('App PC publication exact metadata inventory differs');
 for(const [index,row]of candidate.sources.entries()){
  if(row.file!==scope[index]||row.checkpoint.bytes!==row.accepted.bytes+candidate.commonTail.bytes
    ||row.accepted.bytes!==row.validation.bytes+723)
   throw Error('App PC publication exact document scope differs');
  for(const image of [row.native,row.checkpoint,row.accepted,row.validation])
   if(!Number.isSafeInteger(image.bytes)||image.bytes<1||!/^[a-f0-9]{64}$/u.test(image.sha256)||!/^[a-f0-9]{40}$/u.test(image.gitBlobSha1))
    throw Error('App PC publication exact document image differs');
 }
}
inventory(proof);
export const appPcPublicationPredecessorProof=immutable(proof);
export const isAppPcPublicationHistoricalSource=(file:string):boolean=>proof.sources.some(row=>row.file===file);
function selected(file:string,candidate:Metadata):DocumentImage {
 inventory(candidate);
 const row=candidate.sources.find(item=>item.file===file);
 if(!row)throw Error('App PC publication file not in exact scope');
 return row;
}
function matches(bytes:Uint8Array,image:Image):boolean {
 return bytes.byteLength===image.bytes&&sha(bytes)===image.sha256&&blob(bytes)===image.gitBlobSha1;
}
export function verifyAppPcPublicationImage(file:string,stage:Stage,source:string|Uint8Array,candidate=appPcPublicationPredecessorProof):void {
 const row=selected(file,candidate),bytes=typeof source==='string'?Buffer.from(source,'utf8'):source;
 if(!matches(bytes,row[stage]))throw Error('App PC publication complete document image differs: '+stage);
}
export function projectAppPcPublicationAcceptedSource(file:string,source:string,original:OriginalPublicationCatalog,candidate=appPcPublicationPredecessorProof):string {
 const row=selected(file,candidate),current=Buffer.from(source,'utf8');
 if(!matches(current,row.checkpoint))throw Error('App PC publication complete checkpoint document differs');
 decodeMembershipAuditBytes(current);
 const originalRows=original.predecessor_publication;
 if(originalRows.length!==scope.length||originalRows.some((member,index)=>member.file!==scope[index]))
  throw Error('App PC publication original proof scope differs');
 const member=originalRows.find(item=>item.file===file);
 if(!member||member.accepted_sha256!==row.accepted.sha256||member.validation_sha256!==row.validation.sha256
   ||typeof member.accepted_source!=='string'||typeof member.validation_source!=='string')
  throw Error('App PC publication original proof member differs');
 const tail=current.subarray(row.accepted.bytes),prefix=current.subarray(0,row.accepted.bytes);
 if(!matches(tail,candidate.commonTail)||!matches(prefix,row.accepted))
  throw Error('App PC publication exact checkpoint prefix/tail differs');
 // Validate the genuine authenticated original proof against the actual prefix.
 // The return value is sliced current bytes, never a stored-document fallback.
 const accepted=Buffer.from(member.accepted_source,'utf8'),validation=Buffer.from(member.validation_source,'utf8');
 if(!matches(accepted,row.accepted)||!matches(validation,row.validation)
   ||!prefix.equals(accepted)||!prefix.subarray(0,row.validation.bytes).equals(validation))
  throw Error('App PC publication original complete proof image differs');
 decodeMembershipAuditBytes(validation);
 return decodeMembershipAuditBytes(prefix);
}
