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
// Restore the complete D331 reader before applying its own inverse. The
// shipping, DIY, image, supplier archive and card proofs through 8a9c8195
// extended this test helper. Never accept a dated reader as a live input.
const providerReaderImage={
  bytes:36036,sha256:'545698d793fc1122fe22dd408f959ef8fc0d1c555519cdc505d08e8f034d4a1d',
  gitBlobSha1:'e5aa601acd2beb040c6ab4d4a3842ae0c18941e5',
};
// The live goods and official QR readers add exactly two signed merge selections.
const liveProviderReaderImage={
  bytes:36385,sha256:'a1896db2b2adc1d357aa96e128b7c53786055519af5f60681685cc34b13e0612',
  gitBlobSha1:'22b099a1d128869b872353602fca4f41415f43dd',
};
const {projectReleaseDependencyPredecessor}=require('./releaseDependencyHistoricalInput.cjs');
function projectLegacyProviderReader(file,source){
  if(file!==couponReader)return source;
  if(typeof source!=='string')throw Error('Coupon window reader complete current source differs');
  try {
    source=projectReleaseDependencyPredecessor(file,source);
  } catch (cause) {
    throw Error('Coupon window reader complete current source differs', { cause });
  }
  // Undo only the checkout SKU proof wiring before replaying the older reader.
  const currentBytes=Buffer.from(source,'utf8');
  if(!matches(currentBytes,{"bytes": 40379, "sha256": "e99aa287b77421a56ad8539ea238c9df93a53ab3e1324ac0396f923008d0aede", "gitBlobSha1": "88fe752126a5a9296448fd300e54cfc7e98026b1"}) ||
     decode(currentBytes)!==source)throw Error('Coupon window reader complete current source differs');
  const previousBytes=Buffer.concat([
    currentBytes.subarray(0,28235),
    currentBytes.subarray(29147,29389),
    currentBytes.subarray(29445)
  ]);
  // Restore the 3243dc3b reader before its independent supplier selector.
  source=decode(previousBytes);
  const permissionReader=Buffer.from(source,'utf8');
  if(!matches(permissionReader,{"bytes": 39411, "sha256": "afe309ac87063db92f4b05462ab4652446a6fe5e5bb7da5ff8fc1444daee4051", "gitBlobSha1": "059d0eb921404e4a9469988bbf5741d0e94b48c9"})||decode(permissionReader)!==source)
    throw Error('Coupon window reader complete current source differs');
  source=decode(Buffer.concat([permissionReader.subarray(0,22174),permissionReader.subarray(22229)]));
  const reviewReader=Buffer.from(source,'utf8');
  if(!matches(reviewReader,{"bytes": 39356, "sha256": "ec2480430b960bd1ca657384ad7fdf77edea00d7a3273d8445047ac289b91b84", "gitBlobSha1": "7bfa94c46f5c2e6f9d0807a2b48a2f808b801606"})||decode(reviewReader)!==source)
    throw Error('Coupon window reader complete current source differs');
  source=decode(Buffer.concat([reviewReader.subarray(0,25107),reviewReader.subarray(26477)]));
  const consentReader=Buffer.from(source,'utf8');
  if(!matches(consentReader,{"bytes": 37986, "sha256": "a7add17d4c4b3915141037bf8a1804e03f2dbd3c246ae073cbfb101b86b0be8f", "gitBlobSha1": "c6274bbf9caf6c0ae3a205c41035b4bc35dbe4c5"})||decode(consentReader)!==source)
    throw Error('Coupon window reader complete current source differs');
  source=decode(Buffer.concat([consentReader.subarray(0,27052),consentReader.subarray(27692)]));
  if(!matches(Buffer.from(source),{"bytes": 37346, "sha256": "97a72331748d23e0c739d7a6862701c79a8de87192fd109ed3d5426cbc76756a", "gitBlobSha1": "cc90f7f0047dae34be166e798746f24a5a8e2f4b"}))
    throw Error('Coupon window reader complete current source differs');
  source=source.replace('60a50e519e4486c3d4edebbf797abd942d3b250346551ff51245904b099caae3','f7238fc0c751caa4419416d50a1f198c2ca4da189145496ffdfd7d8fe462931c');
  const physical=Buffer.from(source,'utf8');
  if(!matches(physical,{bytes:37346,sha256:'cf65ad0af509bacb140636d5ca1d65d2f5fef297abbf14949c0673c44366efbd',
    gitBlobSha1:'96a3382ca85907d068f2087199327fbf14c0685a'})||decode(physical)!==source)
    throw Error('Coupon window reader complete current source differs');
  source=decode(Buffer.concat([physical.subarray(0,27851),
    Buffer.from("  const predecessor = file === 'workers-ts/test/supplier-order-generations.test.ts'\n"),physical.subarray(28825)]));
  // Verify the sole new membership selector before restoring the live-goods reader.
  const offline=Buffer.from(source,'utf8');
  if(!matches(offline,{bytes:36456,sha256:'97ef57fc557861945cf687b49149572dabd8f279d60e60bdcca5e7b61d115d9b',
    gitBlobSha1:'c5e3215c9bb4cb38dec7870c9c8f279f280d3cac'})||decode(offline)!==source)
    throw Error('Coupon window reader complete current source differs');
  const selector="  'workers-ts/src/services/supplier/SupplierOfflinePaymentService.ts',\n";
  const current=Buffer.concat([offline.subarray(0,21899),offline.subarray(21970)]);
  if(!matches(current,liveProviderReaderImage)||decode(current)!==source.replace(selector,''))
    throw Error('Coupon window reader complete current source differs');
  const bytes=Buffer.concat([current.subarray(0,28140),current.subarray(28489)]);
  if(!matches(bytes,providerReaderImage))
    throw Error('Coupon window reader complete current source differs');
  const dated=Buffer.concat([
    bytes.subarray(0,19923),bytes.subarray(20936,22221),bytes.subarray(23040,23119),
    bytes.subarray(23169,27628),bytes.subarray(29125,34528),
    Buffer.from('export const isAdminAuthorInput = (file: string) => adminAuthorInputs.some(row => row.file === file);\n'),
    bytes.subarray(34739,34820),bytes.subarray(35922),
  ]);
  if(!matches(dated,couponReaderImage))throw Error('D331 provider reader complete predecessor differs');
  return decode(dated);
}
function projectCouponWindowReaderPredecessor(file,source){
  source=projectLegacyProviderReader(file,source);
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
// The D299 workflow image predates the two combination-report migrations.
// Only dated readers may remove the two added psql lines from the exact file.
function projectCombinationWorkflowPredecessor(file,source){
  if(file!=='.github/workflows/worker-seckill-qr-delivery-pg16.yml')return source;
  const current={bytes:5692,sha256:'aea6003c9add98653a904292934972ebe88a46525bd81219f5df2cadff4d403f',
    gitBlobSha1:'8088f9bb9d1151dca80e47e10bf4626083fe94ca'};
  const predecessor={bytes:5562,sha256:'2b359dc5b4c384bd9fe6ea11d691b1df4c17e90cbe25af0af231625ea10493ba',
    gitBlobSha1:'08969ba7dae9f067e531fc782138602b8b22bb16'};
  if(typeof source!=='string')throw Error('Combination workflow complete current source differs');
  const bytes=Buffer.from(source,'utf8');
  if(!matches(bytes,current)||decode(bytes)!==source)throw Error('Combination workflow complete current source differs');
  const previous=Buffer.concat([bytes.subarray(0,2420),bytes.subarray(2482,2678),bytes.subarray(2746)]);
  if(!matches(previous,predecessor))throw Error('Combination workflow complete predecessor differs');
  return decode(previous);
}
const {projectCancellationSettings,projectCancellationRuntime}=require('./adminProductShippingTemplateHistoricalInput.cjs');
function projectLegacyBrowserEntryHistoricalInput(file,source){
  source=projectCancellationSettings(file,projectCancellationRuntime(file,source));
  if(file==='workers-ts/test/helpers/workHistoryAdminAudit.ts'){
    if(typeof source!=='string')throw Error('Work history reader complete current source differs');
    const bytes=Buffer.from(source,'utf8');
    if(!matches(bytes,{bytes:3323,sha256:'0dbea65913da5dbace65f6f687cd6d750cedd7fc08202e6f0a9c7209f2c6b200',
      gitBlobSha1:'20a402d4bcca6887f6a674fa98516a808327de4d'})||decode(bytes)!==source)
      throw Error('Work history reader complete current source differs');
    const previous=Buffer.concat([bytes.subarray(100,2603),bytes.subarray(2785)]);
    if(!matches(previous,{bytes:3041,sha256:'a144551dd22f18adbc4053485110a8196b90dfac9005279701bd47fe11835c1a',
      gitBlobSha1:'56006006ffcee6006656af90977b3b533940d81d'}))
      throw Error('Work history reader complete predecessor differs');
    source=decode(previous);
  }
  source=projectCombinationWorkflowPredecessor(file,source);
  source=projectCouponWindowReaderPredecessor(file,source);
  const d314=projectAdminCityDeliveryRecordEntryPredecessor(file,source);
  return projectD313LegacyBrowserEntryHistoricalInput(file,projectAdmZipProviderIdentityPredecessor(file,d314));
}
module.exports={projectLegacyProviderReader,projectLegacyBrowserEntryHistoricalInput,projectD313LegacyBrowserEntryHistoricalInput,projectCouponWindowReaderPredecessor};
