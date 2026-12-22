'use strict';
// D314 exact predecessor projection for historical readers only. The active
// D3 gate continues to read the physical reviewed baseline with the new ID.
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {TextDecoder}=require('node:util');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const decode=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
const raw=readFileSync(resolve(__dirname,'../fixtures/admzip-provider-identity-predecessor-20261211.json'));
if(sha(raw)!=='68db925752f7baff68975593f20e74e0839a0af221e716cbfeee986c1728972a')
  throw Error('Adm-zip provider identity immutable historical proof differs');
const proof=JSON.parse(decode(raw));
const files=[
  'view/uniapp-ts/scripts/d3-advisory-gate.baseline.json',
  'view/uniapp-ts/scripts/d3-advisory-gate.test.cjs',
  'view/uniapp-ts/scripts/terser-ws-source-continuity.test.cjs',
  'workers-ts/test/helpers/adminReadLegacyEntryHistoricalInput.cjs',
  'workers-ts/test/helpers/seckillVisibilitySourceBinding.cjs',
];
if(proof.schema!=='admzip-provider-identity-predecessor/v1'||
   proof.predecessorCommit!=='70122a7f64ca53d8524d67b02200f409ba2452ab'||
   proof.predecessorTree!=='e5422027c887b2da6167a63787a69d710c526a20'||
   !Array.isArray(proof.sources)||JSON.stringify(proof.sources.map(row=>row.file))!==JSON.stringify(files)||
   proof.sources.some(row=>!Array.isArray(row.inverseEdits)||row.inverseEdits.length===0))
  throw Error('Adm-zip provider identity historical source scope differs');
const whole=(bytes,image)=>bytes.length===image.bytes&&sha(bytes)===image.sha256&&blob(bytes)===image.gitBlobSha1;
function base64(value){
  if(typeof value!=='string')throw Error('Adm-zip provider identity exact inverse differs');
  const bytes=Buffer.from(value,'base64');
  if(bytes.toString('base64')!==value)throw Error('Adm-zip provider identity exact inverse differs');
  return bytes;
}
const {projectReleaseDependencyPredecessor}=require('./releaseDependencyHistoricalInput.cjs');
function projectAdmZipProviderIdentityPredecessor(file,source){
  const row=proof.sources.find(item=>item.file===file);
  // Only the dependency and reader inputs which enter this view as physical
  // bytes. The purchase, checkpoint and read assembly layers own other paths.
  if (file.startsWith('view/uniapp-ts/') || file.startsWith('view/pc-ts/') ||
      file.startsWith('view/kefu-ts/') || file.startsWith('view/supplier-ts/') ||
      file === 'view/admin-ts/package-lock.json' ||
      file === 'workers-ts/test/helpers/adminReadLegacyEntryHistoricalInput.cjs' ||
      file === 'workers-ts/test/helpers/kefuProofReaderSourceBinding.ts' ||
      file === 'workers-ts/test/product-community-compiler-budget-source-continuity.test.ts')
    source = projectReleaseDependencyPredecessor(file, source);
  if(!row)return source;
  if(typeof source!=='string')throw Error('Adm-zip provider identity complete current source differs');
  const bytes=Buffer.from(source,'utf8');
  if(!whole(bytes,row.current))throw Error('Adm-zip provider identity complete current source differs');
  let cursor=0,previousOffset=-1;const parts=[];
  for(const edit of row.inverseEdits){
    const after=base64(edit.afterBase64),before=base64(edit.beforeBase64),offset=edit.offset;
    if(!Number.isSafeInteger(offset)||offset<=previousOffset||offset<cursor||
       offset+after.length>bytes.length||(!after.length&&!before.length)||
       !bytes.subarray(offset,offset+after.length).equals(after))
      throw Error('Adm-zip provider identity exact inverse differs');
    parts.push(bytes.subarray(cursor,offset),before);
    cursor=offset+after.length;previousOffset=offset;
  }
  parts.push(bytes.subarray(cursor));
  const previous=Buffer.concat(parts);
  if(!whole(previous,row.predecessor))throw Error('Adm-zip provider identity complete predecessor differs');
  return decode(previous);
}
module.exports={projectAdmZipProviderIdentityPredecessor};
