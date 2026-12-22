'use strict';
// Complete-image projection for dated source proofs only. Current runtime,
// gates, source scans, and build inputs continue to read the actual files.
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {TextDecoder}=require('node:util');
const {projectMinimatchPatchPredecessor}=require('../../../view/uniapp-ts/scripts/minimatch-patch-source-continuity.cjs');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const decode=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
const raw=readFileSync(resolve(__dirname,'../fixtures/admin-read-legacy-entry-predecessors-20261208.json'));
if(sha(raw)!=='046f0aa446a2416c6dc593cd8e492693a3df604a38f00cfd14ff8640c709f361')
  throw Error('Admin read legacy entry immutable source proof differs');
const proof=JSON.parse(decode(raw));
const paths=[
  "view/admin-ts/scripts/admin-navigation-runtime.test.cjs",
  "view/admin-ts/src/router/index.ts",
  "workers-ts/src/controllers/api/v1/AdminProductDetailDesignController.ts",
  "workers-ts/src/routes/adminapi.ts",
  "workers-ts/src/routes/v1/index.ts",
  "workers-ts/src/services/admin/AdminPermissionService.ts",
  "workers-ts/test/admin-cms-user-read-admin-audit.test.ts",
  "workers-ts/test/admin-combination-bargain-agreement-index-admin-audit.test.ts",
  "workers-ts/test/admin-geographic-paid-membership-rights-entry-admin-audit.test.ts",
  "workers-ts/test/admin-integral-coupon-legal-content-admin-audit.test.ts",
  "workers-ts/test/admin-integral-discount-growth-records-admin-audit.test.ts",
  "workers-ts/test/admin-paid-membership-spending-entry-admin-audit.test.ts",
  "workers-ts/test/admin-pickup-feature-gate-sign-records-entry-admin-audit.test.ts",
  "workers-ts/test/admin-refund-reason-points-ledger-entry-admin-audit.test.ts",
  "workers-ts/test/admin-seckill-wechat-member-clause-admin-audit.test.ts",
  "workers-ts/test/admin-shipping-wallet-bill-admin-audit.test.ts",
  "workers-ts/test/admin-speechcraft-wechat-category-agent-explanation-admin-audit.test.ts",
  "workers-ts/test/admin-staff-source-binding.test.ts",
  "workers-ts/test/admin-store-source-binding.test.ts",
  "workers-ts/test/helpers/adminPickupFeatureGateSignRecordsEntryAdminAudit.ts",
  "workers-ts/test/helpers/legacyNewsListEntryHistoricalInput.cjs",
  "workers-ts/test/helpers/legacyNewsListEntryHistoricalInput.ts",
  "workers-ts/test/helpers/providerHistoricalInputs.ts",
  "workers-ts/test/legacy-news-list-entry-source-continuity.test.ts",
  "workers-ts/test/message-center-source-binding.test.ts",
  "workers-ts/test/pc-projection-author-historical-inputs.test.ts",
  "workers-ts/test/reviewed-route-tail-source-binding.test.ts"
];
if(proof.schema!=='admin-read-legacy-entry-predecessors/v1'||
   proof.predecessorCommit!=='14e0128c34ae92298312bddca2b64df4b3353ee3'||
   proof.predecessorTree!=='f72758a289a378ba7a15a8d7202eef72f6a27c36'||
   !Array.isArray(proof.sources)||JSON.stringify(proof.sources.map(row=>row.file))!==JSON.stringify(paths)||
   proof.sources.some(row=>!Array.isArray(row.inverseEdits)||row.inverseEdits.length===0))
  throw Error('Admin read legacy entry historical proof scope differs');
function matches(bytes,image){
  return bytes.length===image.bytes&&sha(bytes)===image.sha256&&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')===image.gitBlobSha1;
}
function projectAdminReadLegacyEntryHistoricalInput(file,source){
  // The older compiler-budget proof receives the physical current guard via
  // this exact latest historical chain, not through the runtime partition.
  if(file==='view/uniapp-ts/scripts/uni-runtime-ci-partition.cjs')
    return projectMinimatchPatchPredecessor(file,source);
  const row=proof.sources.find(entry=>entry.file===file);
  if(!row)return source;
  if(typeof source!=='string')throw Error('Admin read legacy entry complete current source differs');
  const current=Buffer.from(source,'utf8');
  if(!matches(current,row.current))throw Error('Admin read legacy entry complete current source differs');
  let cursor=0;const parts=[];
  for(const {start,removeBytes,restoreUtf8} of row.inverseEdits){
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(removeBytes)||start<cursor||
       removeBytes<0||start+removeBytes>current.length||typeof restoreUtf8!=='string')
      throw Error('Admin read legacy entry exact inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const previous=Buffer.concat(parts);
  if(!matches(previous,row.predecessor))throw Error('Admin read legacy entry complete predecessor differs');
  return decode(previous);
}
const {projectLegacyBrowserEntryHistoricalInput}=require('./legacyBrowserEntryHistoricalInput.cjs');
function projectAdminReadLegacyEntryHistoricalChain(file,source){
  // These exact dependency/Seckill historical paths enter their dedicated
  // source readports, which already own the D314 inverse. Do not project twice
  // while continuing through the older Admin historical chain.
  if(file==='view/uniapp-ts/scripts/uni-runtime-ci-partition.cjs'||
     file==='view/uniapp-ts/package-lock.json'||
     file==='view/uniapp-ts/scripts/d3-advisory-gate.baseline.json'||
     file==='view/uniapp-ts/scripts/d3-advisory-gate.test.cjs'||
     file==='view/uniapp-ts/scripts/terser-ws-source-continuity.test.cjs')
    return projectAdminReadLegacyEntryHistoricalInput(file,source);
  return projectAdminReadLegacyEntryHistoricalInput(file,projectLegacyBrowserEntryHistoricalInput(file,source));
}
module.exports={
  projectAdminReadLegacyEntryHistoricalInput:projectAdminReadLegacyEntryHistoricalChain,
  projectD309AdminReadLegacyEntryHistoricalInput:projectAdminReadLegacyEntryHistoricalInput
};
