/** The Staff author proof observes this one source unchanged. Verify its
 * complete current image before exposing the exact old observation; runtime
 * and other author proof readers never use this test-local source view. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMembershipAuditBytes } from './membershipAuditReaderSourceBinding';

interface Image { bytes:number; sha256:string; gitBlobSha1:string }
interface Origin { commit:string; gitBlobSha1:string }
interface Edit { start:number; removeBytes:number; removeSha256:string; restoreUtf8:string }
interface Proof { schema:string; baselineHead:string; source:{file:string; current:Image; predecessor:Image;
  currentOrigin:Origin; predecessorOrigin:Origin; inverseEdits:Edit[]} }
export const STAFF_WRITEOFF_OBSERVED_FILE='workers-ts/src/services/order/StoreOrderWriteoffService.ts';
const sha=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
const blob=(value:Uint8Array)=>createHash('sha1').update(`blob ${value.byteLength}\0`).update(value).digest('hex');
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/staff-observed-writeoff-source-predecessor-20261204.json'));
if(sha(raw)!=='2fd1280743bcc7cebfeec02e5d5f0f54fb6a825e3135748e92d6a8f1137d3c96')throw Error('Staff writeoff observed-source immutable proof differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as Proof;
const canonical=sha(JSON.stringify(proof));
function immutable<T>(value:T):T{if(value&&typeof value==='object'){for(const child of Object.values(value))immutable(child);Object.freeze(value);}return value;}
function inventory(candidate:Proof):void{
  if(sha(JSON.stringify(candidate))!==canonical||candidate.schema!=='staff-observed-writeoff-source-predecessor/v1'
    ||candidate.baselineHead!=='8b3cf2df9274ddbc72e1060cb5e602d0a61359a1'||candidate.source.file!==STAFF_WRITEOFF_OBSERVED_FILE)
    throw Error('Staff writeoff observed-source complete proof differs');
  const row=candidate.source;
  if(row.currentOrigin.commit!=='fc3f830c977cc625928f9d288ca335db20a61bcc'||row.predecessorOrigin.commit!=='01f21d493f5a1caa6d7309782b8f5bed91730fd3'
    ||row.currentOrigin.gitBlobSha1!==row.current.gitBlobSha1||row.predecessorOrigin.gitBlobSha1!==row.predecessor.gitBlobSha1||row.inverseEdits.length!==16)
    throw Error('Staff writeoff observed-source exact origin differs');
  for(const image of [row.current,row.predecessor])if(!Number.isSafeInteger(image.bytes)||image.bytes<1
    ||!/^[a-f0-9]{64}$/u.test(image.sha256)||!/^[a-f0-9]{40}$/u.test(image.gitBlobSha1))throw Error('Staff writeoff observed-source image differs');
}
inventory(proof);
export const staffWriteoffObservedSourceBinding=immutable(proof);
const whole=(bytes:Uint8Array,image:Image):boolean=>bytes.byteLength===image.bytes&&sha(bytes)===image.sha256&&blob(bytes)===image.gitBlobSha1;
export function reverseStaffWriteoffObservedSource(file:string,source:string,candidate=staffWriteoffObservedSourceBinding):string{
  inventory(candidate);const row=candidate.source;
  if(file!==row.file)throw Error('Staff writeoff observed-source path differs');
  const current=Buffer.from(source,'utf8');
  if(!whole(current,row.current))throw Error('Staff writeoff observed-source complete current bytes differ');
  const parts:Buffer[]=[];let cursor=0;
  for(const {start,removeBytes,removeSha256,restoreUtf8} of row.inverseEdits){
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(removeBytes)||start<cursor||removeBytes<0||start+removeBytes>current.length
      ||sha(current.subarray(start,start+removeBytes))!==removeSha256||typeof restoreUtf8!=='string'||removeBytes===0&&!restoreUtf8)
      throw Error('Staff writeoff observed-source exact inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));const previous=Buffer.concat(parts);
  if(!whole(previous,row.predecessor))throw Error('Staff writeoff observed-source complete predecessor bytes differ');
  return decodeMembershipAuditBytes(previous);
}
