/** App-only historical whole-addition source evidence. The production source
 * and all other readers remain current; this port is used only by the old
 * App proof's six complete-image checks. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeMembershipAuditBytes} from './membershipAuditReaderSourceBinding';

interface Image {bytes:number;sha256:string;gitBlobSha1:string}
interface Edit {start:number;removeBytes:number;removeSha256:string;restoreUtf8:string}
type Origin={kind:'git';commit:string;gitBlobSha1:string}
 |{kind:'canonical-old-test-source';snapshot:string;independentSnapshot:string;
   acceptedInputManifestSha256:string;candidateInputManifestSha256:string;independentInputManifestSha256:string};
interface Source {file:string;current:Image;predecessor:Image;currentOrigin:string;predecessorOrigin:Origin;inverseEdits:Edit[]}
interface Proof {schema:string;baselineCommit:string;baselineTree:string;originalAppProofSha256:string;sources:Source[]}
const scope=[
 ['workers-ts/src/migrations/runAdminWechatAppUpgrade.ts',8],
 ['workers-ts/src/services/admin/AdminWechatAppService.ts',3],
 ['workers-ts/src/services/payment/NativeAppPaymentAuthority.ts',1],
 ['workers-ts/src/services/payment/NativeAppRefundProviderAuthority.ts',3],
 ['workers-ts/test/membership-native-payment-contract.test.ts',5],
 ['workers-ts/test/native-app-payment-transport.test.ts',18],
] as const;
const sha=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
const blob=(value:Uint8Array)=>createHash('sha1').update(`blob ${value.byteLength}\0`).update(value).digest('hex');
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-whole-addition-predecessors-20261204.json'));
if(sha(raw)!=='ac13c912644934f478710f70769a8f25d55cc0dcfcae8c419e978dad7c6bd93e')
 throw Error('App whole-addition immutable proof bytes differ');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as Proof;
const canonical=sha(JSON.stringify(proof));
function immutable<T>(value:T):T {
 if(value&&typeof value==='object'){for(const child of Object.values(value))immutable(child);Object.freeze(value);}
 return value;
}
function inventory(candidate:Proof):void {
 if(sha(JSON.stringify(candidate))!==canonical||candidate.schema!=='app-whole-addition-predecessors/v1'
  ||candidate.baselineCommit!=='96556f9d28ecef01933aecb9f2f55495693cafb5'
  ||candidate.baselineTree!=='05461976fe222d860d793c25a3c3113fd9e504bd'
  ||candidate.originalAppProofSha256!=='2b7be99b30a9e637f93656e89cea53e7fde7c36c9c19dd626ec5b4259a323c8d'
  ||candidate.sources.length!==scope.length
  ||new Set(candidate.sources.map(row=>row.file)).size!==scope.length)
  throw Error('App whole-addition exact proof inventory differs');
 for(const [index,row] of candidate.sources.entries()){
  const [file,edits]=scope[index]!;
  if(row.file!==file||row.inverseEdits.length!==edits||row.currentOrigin!==candidate.baselineCommit)
   throw Error('App whole-addition exact source scope differs');
  for(const image of [row.current,row.predecessor])if(!Number.isSafeInteger(image.bytes)||image.bytes<1
    ||!/^[a-f0-9]{64}$/u.test(image.sha256)||!/^[a-f0-9]{40}$/u.test(image.gitBlobSha1))
   throw Error('App whole-addition exact image metadata differs');
  const origin=row.predecessorOrigin;
  if(index<4){
   if(origin.kind!=='git'||origin.commit!=='d715da71abf6ce6f3dba6f2ee1b57e143744ebe3'||origin.gitBlobSha1!==row.predecessor.gitBlobSha1)
    throw Error('App whole-addition exact historical Git origin differs');
  }else if(origin.kind!=='canonical-old-test-source'
    ||origin.snapshot!=='recovery-01/inputs-candidate18/'+file
    ||origin.independentSnapshot!=='source-reset-run-01/failed-source01-inputs/'+file
    ||origin.acceptedInputManifestSha256!=='6dd59e533d9504621292f4e1f9971996311dc570c680dbadce6eee84ba0c87ca'
    ||origin.candidateInputManifestSha256!=='39a067009063baa660ed4a70a0b88840e4082b99b7417080c8ee8e09102aa988'
    ||origin.independentInputManifestSha256!=='2f6fa6f7713d99b6577664204390ec26090df429a8180368bd57e5d0e4b7c2b1')
   throw Error('App whole-addition exact historical test-source origin differs');
 }
}
inventory(proof);
export const appWholeAdditionPredecessorProof=immutable(proof);
export const isAppWholeAdditionSuccessor=(file:string):boolean=>proof.sources.some(row=>row.file===file);
function matches(value:Uint8Array,image:Image):boolean {
 return value.byteLength===image.bytes&&sha(value)===image.sha256&&blob(value)===image.gitBlobSha1;
}
export function reverseAppWholeAdditionSource(file:string,source:Uint8Array,candidate=appWholeAdditionPredecessorProof):Buffer {
 inventory(candidate);
 const row=candidate.sources.find(item=>item.file===file);
 if(!row)throw Error('App whole-addition source not in exact scope');
 const current=Buffer.from(source);
 if(!matches(current,row.current))throw Error('App whole-addition complete current source differs');
 decodeMembershipAuditBytes(current);
 const parts:Buffer[]=[];let cursor=0;
 for(const {start,removeBytes,removeSha256,restoreUtf8} of row.inverseEdits){
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(removeBytes)||start<cursor||removeBytes<0||start+removeBytes>current.length
   ||sha(current.subarray(start,start+removeBytes))!==removeSha256||typeof restoreUtf8!=='string'||removeBytes===0&&!restoreUtf8)
   throw Error('App whole-addition exact inverse edit differs');
  parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));cursor=start+removeBytes;
 }
 parts.push(current.subarray(cursor));
 const previous=Buffer.concat(parts);
 if(!matches(previous,row.predecessor))throw Error('App whole-addition complete predecessor source differs');
 decodeMembershipAuditBytes(previous);
 return previous;
}
