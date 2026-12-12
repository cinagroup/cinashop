'use strict';
// Exact D313 complete-image projection only for immutable historical proofs.
// Current routing, authoring, builds and current AST scans read native files.
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {TextDecoder}=require('node:util');
const {projectAdmZipProviderIdentityPredecessor}=require('./admZipProviderIdentityHistoricalInput.cjs');
const {projectAdminCityDeliveryRecordEntryPredecessor}=require('./adminCityDeliveryRecordEntryHistoricalInput.cjs');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const decode=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
const raw=readFileSync(resolve(__dirname,'../fixtures/legacy-browser-entry-predecessors-20261210.json'));
if(sha(raw)!=='8c31081e5a4d3a9f48f9e93254b3c94546d68fcf9b9ae45ad9bfad05f66d3cdc')
  throw Error('Legacy browser entry immutable source proof differs');
const proof=JSON.parse(decode(raw));
const paths=[
  "view/admin-ts/scripts/read-only-report-entry-runtime.test.cjs",
  "view/admin-ts/src/router/index.ts",
  "view/supplier-ts/package.json",
  "view/supplier-ts/src/router.ts",
  "view/uniapp-ts/scripts/cross-spawn-compat-source-continuity.test.cjs",
  "view/uniapp-ts/scripts/minimatch-patch-source-continuity.cjs",
  "view/uniapp-ts/scripts/minimatch-patch-source-continuity.test.cjs",
  "workers-ts/src/controllers/api/v1/AdminProductCategoryStyleController.ts",
  "workers-ts/src/routes/adminapi.ts",
  "workers-ts/src/routes/v1/index.ts",
  "workers-ts/src/services/admin/AdminPermissionService.ts",
  "workers-ts/test/admin-cms-user-read-admin-audit.test.ts",
  "workers-ts/test/admin-read-legacy-entry-admin-audit.test.ts",
  "workers-ts/test/admin-read-legacy-entry-source-continuity.test.ts",
  "workers-ts/test/admin-staff-source-binding.test.ts",
  "workers-ts/test/admin-store-source-binding.test.ts",
  "workers-ts/test/helpers/adminReadLegacyEntryAdminAudit.ts",
  "workers-ts/test/helpers/adminReadLegacyEntryHistoricalInput.cjs",
  "workers-ts/test/helpers/adminReadLegacyEntryHistoricalInput.ts",
  "workers-ts/test/helpers/providerHistoricalInputs.ts",
  "workers-ts/test/message-center-source-binding.test.ts",
  "workers-ts/test/reviewed-route-tail-source-binding.test.ts"
];
if(proof.schema!=='legacy-browser-entry-predecessors/v1'||
   proof.predecessorCommit!=='d5e6118936092f70a53f629f167023567f16babe'||
   proof.predecessorTree!=='cdf1cf75c55ad761f1b0f72d10a2605be4da914c'||
   !Array.isArray(proof.sources)||JSON.stringify(proof.sources.map(row=>row.file))!==JSON.stringify(paths)||
   proof.sources.some(row=>!Array.isArray(row.inverseEdits)||row.inverseEdits.length===0))
  throw Error('Legacy browser entry historical source scope differs');
function matches(bytes,image){
  return bytes.length===image.bytes&&sha(bytes)===image.sha256&&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')===image.gitBlobSha1;
}
// D331 adds the coupon DAO proof and its dispatch to this reader only.
// The unchanged D313 leaf must still receive the exact earlier reader bytes.
const couponReader='workers-ts/test/helpers/providerHistoricalInputs.ts';
const couponReaderImage={
  bytes:31446,sha256:'56376beb40d51154af8312f5e78a75fb2c0b6753d03e823f461a6175696fa654',
  gitBlobSha1:'1e1181f25ae0a0bbd12d6ca27793b66a66db3a13',
};
function projectCouponWindowReaderPredecessor(file,source){
  if(file!==couponReader)return source;
  if(typeof source!=='string')throw Error('Coupon window reader complete current source differs');
  const bytes=Buffer.from(source,'utf8');
  if(!matches(bytes,couponReaderImage)||decode(bytes)!==source)
    throw Error('Coupon window reader complete current source differs');
  const previous=Buffer.concat([bytes.subarray(0,24141),bytes.subarray(24857,25099),bytes.subarray(25177)]);
  if(!matches(previous,proof.sources.find(row=>row.file===couponReader).current))
    throw Error('Coupon window reader complete predecessor differs');
  return decode(previous);
}
function projectD313LegacyBrowserEntryHistoricalInput(file,source){
  const row=proof.sources.find(entry=>entry.file===file);
  if(!row)return source;
  if(typeof source!=='string')throw Error('Legacy browser entry complete current source differs');
  const current=Buffer.from(source,'utf8');
  if(!matches(current,row.current))throw Error('Legacy browser entry complete current source differs');
  let cursor=0;const parts=[];
  for(const {start,removeBytes,restoreUtf8} of row.inverseEdits){
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(removeBytes)||start<cursor||
       removeBytes<0||start+removeBytes>current.length||typeof restoreUtf8!=='string')
      throw Error('Legacy browser entry exact inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const previous=Buffer.concat(parts);
  if(!matches(previous,row.predecessor))throw Error('Legacy browser entry complete predecessor differs');
  return decode(previous);
}
function projectLegacyBrowserEntryHistoricalInput(file,source){
  source=projectCouponWindowReaderPredecessor(file,source);
  const d314=projectAdminCityDeliveryRecordEntryPredecessor(file,source);
  return projectD313LegacyBrowserEntryHistoricalInput(file,projectAdmZipProviderIdentityPredecessor(file,d314));
}
module.exports={projectLegacyBrowserEntryHistoricalInput,projectD313LegacyBrowserEntryHistoricalInput,projectCouponWindowReaderPredecessor};
