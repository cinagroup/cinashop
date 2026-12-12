'use strict';
// D316 city-delivery record redirect: exact historical-source predecessor
// only. Active routing, builds and live scans read the physical source.
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {TextDecoder}=require('node:util');
const {
  projectLegacyImageBase64Predecessor, projectAdminLegacyOperationsPredecessor,
  projectAdminCombinationStatisticsPredecessor, projectAdminProductShippingTemplatePredecessor,
  projectAdminPromoterListPredecessor,
}=require('./adminProductShippingTemplateHistoricalInput.cjs');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const decode=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
const raw=readFileSync(resolve(__dirname,'../fixtures/admin-city-delivery-record-entry-predecessor-20261211.json'));
if(sha(raw)!=='a46f02b6c58842f917b229b0846641ffa0b19dd881a804254ad6c9d578a502a0')
  throw Error('City delivery record entry immutable historical proof differs');
const proof=JSON.parse(decode(raw));
const files=[
  'view/admin-ts/scripts/read-only-report-entry-runtime.test.cjs',
  'view/admin-ts/src/router/index.ts',
];
if(proof.schema!=='admin-city-delivery-record-entry-predecessor/v1'||
   proof.predecessorCommit!=='caec8181d96be2fab6e55874ce5697ab80f354e6'||
   proof.predecessorTree!=='499b399e2d34022a2661167c8ad197c75b6bf9db'||
   !Array.isArray(proof.sources)||JSON.stringify(proof.sources.map(row=>row.file))!==JSON.stringify(files)||
   proof.sources.some((row,index)=>!Array.isArray(row.inverseEdits)||row.inverseEdits.length!==index+1))
  throw Error('City delivery record entry historical source scope differs');
const whole=(bytes,image)=>bytes.length===image.bytes&&sha(bytes)===image.sha256&&blob(bytes)===image.gitBlobSha1;
function base64(value) {
  if(typeof value!=='string')throw Error('City delivery record entry exact inverse differs');
  const bytes=Buffer.from(value,'base64');
  if(bytes.toString('base64')!==value)throw Error('City delivery record entry exact inverse differs');
  return bytes;
}
function projectAdminCityDeliveryRecordEntryPredecessor(file,source) {
  source=projectLegacyImageBase64Predecessor(file,source);
  source=projectAdminLegacyOperationsPredecessor(file,source);
  source=projectAdminCombinationStatisticsPredecessor(file,source);
  source=projectAdminPromoterListPredecessor(file,source);
  source=projectAdminProductShippingTemplatePredecessor(file,source);
  const row=proof.sources.find(item=>item.file===file);
  if(!row)return source;
  if(typeof source!=='string')throw Error('City delivery record entry complete current source differs');
  const bytes=Buffer.from(source,'utf8');
  if(!whole(bytes,row.current)||decode(bytes)!==source)throw Error('City delivery record entry complete current source differs');
  let cursor=0,previousOffset=-1;const parts=[];
  for(const edit of row.inverseEdits) {
    const after=base64(edit.afterBase64),before=base64(edit.beforeBase64),offset=edit.offset;
    if(!Number.isSafeInteger(offset)||offset<=previousOffset||offset<cursor||
       offset+after.length>bytes.length||(!after.length&&!before.length)||
       !bytes.subarray(offset,offset+after.length).equals(after))
      throw Error('City delivery record entry exact inverse differs');
    parts.push(bytes.subarray(cursor,offset),before);
    cursor=offset+after.length;previousOffset=offset;
  }
  parts.push(bytes.subarray(cursor));
  const previous=Buffer.concat(parts);
  if(!whole(previous,row.predecessor))throw Error('City delivery record entry complete predecessor differs');
  return decode(previous);
}
module.exports={projectAdminCityDeliveryRecordEntryPredecessor};
