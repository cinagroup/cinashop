/** Test-only digest projection for the single observed-unchanged member in
 * chunk zero. Never changes the actual attributes file or returns source bytes.
 * The current archive/privacy rules remain authoritative for every real read. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

interface Image {bytes:number;sha256:string;gitBlobSha1:string}
interface Metadata {
 schema:string;baseCommit:string;baseTree:string;originalAppProofSha256:string;
 observedCount:number;observedEntriesSha256:string;chunkStart:number;chunkSize:number;
 chunkEntriesSha256:string;file:string;
 native:Image;checkpoint:Image;predecessor:Image;predecessorGitOrigins:string[];tail:Image;
}
interface OriginalObservedCatalog {observed_unchanged:Readonly<Record<string,string>>}
const sha=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
const blob=(bytes:Uint8Array)=>createHash('sha1').update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex');
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-observed-unchanged-predecessor-20261204.json'));
if(sha(raw)!=='163ec3315b9028a9be7560cd070b212cf6a94c342251a90aff2d318e47c05d3a')
 throw Error('App observed unchanged immutable metadata differs');
const proof=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw)) as Metadata;
const canonical=sha(JSON.stringify(proof));
function immutable<T>(value:T):T{
 if(value&&typeof value==='object'){for(const child of Object.values(value))immutable(child);Object.freeze(value);}
 return value;
}
function inventory(candidate:Metadata):void{
 if(sha(JSON.stringify(candidate))!==canonical
   ||candidate.schema!=='app-observed-unchanged-predecessor/v1'
   ||candidate.baseCommit!=='6a86a5d6c063ab1c420a424e5ecbc38cc22e4bf5'
   ||candidate.baseTree!=='9a9a2b14a19c2af925fdbc2df3d491df8a68a9e7'
   ||candidate.originalAppProofSha256!=='2b7be99b30a9e637f93656e89cea53e7fde7c36c9c19dd626ec5b4259a323c8d'
   ||candidate.observedCount!==5992||candidate.chunkStart!==0||candidate.chunkSize!==32
   ||candidate.observedEntriesSha256!=='656234be3ca8bc4d45d9447b38525344288da204fa9d1e7427ad9d8253b97b2d'
   ||candidate.chunkEntriesSha256!=='7f7287be92216f72eded9c2d9404667a03e8d881043120b0f1145c8c1787fcfc'
   ||candidate.file!=='.gitattributes'
   ||candidate.native.bytes!==2667||candidate.checkpoint.bytes!==candidate.native.bytes
   ||JSON.stringify(candidate.native)!==JSON.stringify(candidate.checkpoint)
   ||candidate.predecessor.bytes!==1369||candidate.tail.bytes!==1298
   ||candidate.predecessor.bytes+candidate.tail.bytes!==candidate.checkpoint.bytes
   ||candidate.predecessorGitOrigins.length!==2
   ||candidate.predecessorGitOrigins[0]!=='d715da71abf6ce6f3dba6f2ee1b57e143744ebe3'
   ||candidate.predecessorGitOrigins[1]!=='8cdf74a8f14ed95dd35deb804c5a25613ff58046')
  throw Error('App observed unchanged exact metadata inventory differs');
 for(const image of [candidate.native,candidate.checkpoint,candidate.predecessor,candidate.tail])
  if(!Number.isSafeInteger(image.bytes)||image.bytes<1||!/^[a-f0-9]{64}$/u.test(image.sha256)||!/^[a-f0-9]{40}$/u.test(image.gitBlobSha1))
   throw Error('App observed unchanged exact image metadata differs');
}
inventory(proof);
export const appObservedUnchangedPredecessorProof=immutable(proof);
export const isAppObservedUnchangedHistoricalSource=(file:string,chunkStart:number):boolean=>file===proof.file&&chunkStart===proof.chunkStart;
function matches(bytes:Uint8Array,image:Image):boolean{
 return bytes.byteLength===image.bytes&&sha(bytes)===image.sha256&&blob(bytes)===image.gitBlobSha1;
}
export function projectAppObservedUnchangedDigest(file:string,chunkStart:number,native:Uint8Array,checkpoint:Uint8Array,
 original:OriginalObservedCatalog,candidate=appObservedUnchangedPredecessorProof):string{
 inventory(candidate);
 if(!isAppObservedUnchangedHistoricalSource(file,chunkStart))
  throw Error('App observed unchanged file not in exact chunk scope');
 if(!matches(native,candidate.native))throw Error('App observed unchanged complete native image differs');
 if(!matches(checkpoint,candidate.checkpoint)||!Buffer.from(native).equals(Buffer.from(checkpoint)))
  throw Error('App observed unchanged complete checkpoint image differs');
 const entries=Object.entries(original.observed_unchanged);
 if(entries.length!==candidate.observedCount||sha(JSON.stringify(entries))!==candidate.observedEntriesSha256
   ||sha(JSON.stringify(entries.slice(chunkStart,chunkStart+candidate.chunkSize)))!==candidate.chunkEntriesSha256
   ||entries[0]?.[0]!==file||entries[0]?.[1]!==candidate.predecessor.sha256)
  throw Error('App observed unchanged original proof inventory differs');
 // Slice the genuine current bytes; never substitute on disk or export the
 // predecessor content. All other chunk members use the unchanged reader.
 const prefix=checkpoint.subarray(0,candidate.predecessor.bytes),tail=checkpoint.subarray(candidate.predecessor.bytes);
 if(!matches(prefix,candidate.predecessor)||!matches(tail,candidate.tail))
  throw Error('App observed unchanged exact prefix and tail differ');
 return sha(prefix);
}
