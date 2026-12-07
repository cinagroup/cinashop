'use strict';
// The historical provider-helper source image only. Do not project native
// current reads of production source or any old inventory/report output.
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const decode=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:false}).decode(bytes);
const file='workers-ts/test/helpers/providerHistoricalInputs.ts';
const raw=readFileSync(resolve(__dirname,'../fixtures/pc-projection-author-reader-wiring-predecessor-20261207.json'));
if(sha(raw)!=='0f53e0131796b632a64e4335b8cf85f1bf8f42cf37779f2bed45baca1ce4e02e')
  throw Error('PC and projection historical provider reader wiring proof differs');
const proof=JSON.parse(decode(raw));
if(proof.schema!=='pc-projection-author-reader-wiring-predecessor/v1'||
   proof.predecessorCommit!=='8d312d6270d4d7fe90fdef6ad6062768c8f2efbf'||
   proof.predecessorTree!=='b77e8b721956718eaacf18525f360713877635cf'||
   !Array.isArray(proof.sources)||proof.sources.length!==1||proof.sources[0].file!==file||
   !Array.isArray(proof.sources[0].inverseEdits)||proof.sources[0].inverseEdits.length===0)
  throw Error('PC and projection historical provider reader wiring scope differs');
const row=proof.sources[0];
function matches(bytes,image){
  return bytes.length===image.bytes&&sha(bytes)===image.sha256&&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')===image.gitBlobSha1;
}
function projectD308PcProjectionAuthorWiringHistoricalInput(name,source){
  if(name!==file)return source;
  if(typeof source!=='string')throw Error('PC and projection provider wiring complete current source differs');
  const bytes=Buffer.from(source,'utf8');
  if(!matches(bytes,row.current))throw Error('PC and projection provider wiring complete current source differs');
  let cursor=0;
  const parts=[];
  for(const {start,removeBytes,restoreUtf8} of row.inverseEdits){
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(removeBytes)||start<cursor||
       removeBytes<0||start+removeBytes>bytes.length||typeof restoreUtf8!=='string')
      throw Error('PC and projection provider wiring exact inverse differs');
    parts.push(bytes.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(bytes.subarray(cursor));
  const before=Buffer.concat(parts);
  if(!matches(before,row.predecessor))throw Error('PC and projection provider wiring complete predecessor differs');
  return decode(before);
}
module.exports={projectD308PcProjectionAuthorWiringHistoricalInput};
