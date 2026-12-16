/** Test-only digest projections for exact observed-unchanged members.
 * Real source reads and the existing App proof inventory stay unchanged. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {reverseAdminStoreCheckpointSource} from './adminStoreCheckpointSourceBinding';
import {projectMigrationMergeInput} from './providerHistoricalInputs';
import {decodeMembershipAuditBytes,membershipLiveAuditProof,reverseMembershipAuditInput} from './membershipAuditReaderSourceBinding';
import {projectReviewedRouteTailReportSource} from './reviewedRouteTailReportSources';
import {projectCityTimestampManifestPredecessor} from '../../scripts/schema-constant-source-proof-report';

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
const cityTimestampChunk = {
 start: 2208,
 entriesSha256: 'b08414fb41259b3e55ffd7ab4bd6b2f62dbf2bbf68ef2362476a1986172c6ff7',
 members: [
  {file:'workers-ts/scripts/data-migration/manifest.ts',index:2222},
  {file:'workers-ts/scripts/data-migration/runner.ts',index:2229},
 ],
} as const;
const runnerFile = 'workers-ts/scripts/data-migration/runner.ts';
interface TimestampInverse {
 current:Image;predecessor:Image;inverseEdits:{offset:number;afterUtf8:string;beforeUtf8:string}[];
}
const runnerProofRaw = readFileSync(resolve(import.meta.dirname,'../fixtures/app-city-timestamp-runner-predecessor-20261211.json'));
if(sha(runnerProofRaw)!=='34e1df158c19a505234f9fc01ba1b348e957f78cd78c0e831f9ffaaaac97d01a')
 throw Error('App city timestamp runner immutable proof differs');
const runnerProof = JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(runnerProofRaw)) as TimestampInverse & {
 schema:string;file:string;currentCommit:string;currentTree:string;predecessorCommit:string;predecessorTree:string;
};
if(runnerProof.schema!=='app-city-timestamp-runner-predecessor/v1'||runnerProof.file!==runnerFile
 ||runnerProof.currentCommit!=='e6d73b051c9dcef529d65faff79bb07ae35bed1e'
 ||runnerProof.currentTree!=='9a481e6acab9c028b23a703923893c7f487fc968'
 ||runnerProof.predecessorCommit!=='be40d20224635b7619c838cf4a09542664482cad'
 ||runnerProof.predecessorTree!=='a1e8170515c39f2a9fd4324b84b7fbf4fa88112d'
 ||runnerProof.inverseEdits.length!==6)
 throw Error('App city timestamp runner historical scope differs');

// Only these six direct reads have a pre-timestamp image identical to the App
// catalog. The merge checkpoint owns its own inverses. Lottery predates this change.
const cityManifestRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-city-manifest-predecessors-20261211.json'));
if(sha(cityManifestRaw)!=='5c90d6a40f2bb294a9ea1d54302f3e86a7abff51978f6eed0d58267feacbb98d')
 throw Error('App city manifest immutable proof differs');
const cityManifestProof=immutable(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(cityManifestRaw)) as {
 schema:string;currentCommit:string;currentTree:string;predecessorCommit:string;predecessorTree:string;
 members:(TimestampInverse & {file:string;index:number;chunkStart:number;chunkEntriesSha256:string})[];
});
if(cityManifestProof.schema!=='app-city-manifest-predecessors/v1'
 ||cityManifestProof.currentCommit!==runnerProof.currentCommit||cityManifestProof.currentTree!==runnerProof.currentTree
 ||cityManifestProof.predecessorCommit!==runnerProof.predecessorCommit||cityManifestProof.predecessorTree!==runnerProof.predecessorTree
 ||cityManifestProof.members.map(row=>row.index).join(',')!=='4273,5339,5378,5440,5445,5696'
 ||cityManifestProof.members.some(({index,chunkStart,inverseEdits})=>
   chunkStart!==index-index%proof.chunkSize||inverseEdits.length!==1
   ||inverseEdits[0]?.afterUtf8!=='2026-08-11.58'||inverseEdits[0]?.beforeUtf8!=='2026-08-11.57'))
 throw Error('App city manifest historical scope differs');
const cityManifestMember=(file:string,chunkStart:number)=>
 cityManifestProof.members.find(row=>row.file===file&&row.chunkStart===chunkStart);

// Historical App inventory only. Pin both complete images before admitting
// a reverse edit. Do not replace the file or the live source seen by other tests.
interface ObservedByteEdits {
 file:string; index:number; chunkStart:number; chunkEntriesSha256:string;
 current:Image; predecessor:Image;
 inverseEdits:{offset:number; afterBytes:number; beforeUtf8:string}[];
}
const pickingDdlRaw = readFileSync(resolve(import.meta.dirname,'../fixtures/app-supplier-picking-ddl-predecessors-20261211.json'));
if(sha(pickingDdlRaw)!=='7a90c2cee1327150c1a5f924a8f1cf2e63a283a0b4fc4ce024b9281da3af49e0')
 throw Error('App picking and DDL inverse inventory differs');
const pickingDdlProof = immutable(JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(pickingDdlRaw)) as {
 schema:string; currentCommit:string; currentTree:string; predecessorCommit:string; predecessorTree:string;
 members:ObservedByteEdits[];
});
if(pickingDdlProof.schema!=='app-supplier-picking-ddl-predecessors/v1'
 ||pickingDdlProof.currentCommit!=='41c53383fc904cf69238e1e5df592100ee6d91c8'
 ||pickingDdlProof.currentTree!=='03138e2ad92791c4c255f7df2c56223cf59d71f5'
 ||pickingDdlProof.predecessorCommit!=='e60f8f5c8c7758cd2ef5420393af4ca6f554081c'
 ||pickingDdlProof.predecessorTree!=='96299946e1981bd38314be9acfbe0dce38e76f7b'
 ||pickingDdlProof.members.map(row=>row.index).join(',')!=='1061,2726,2728,2730,2748,3657,5717,5718')
 throw Error('App picking and DDL historical scope differs');
// Presale and group-buy outboxes share the same original 32-file inventory.
// Their only permitted inverse restores the exact String.raw declaration.
const outboxMembers: readonly ObservedByteEdits[] = immutable([
  {
    "file": "workers-ts/src/migrations/pinkSuccessNotice.ts",
    "index": 2723,
    "chunkStart": 2720,
    "chunkEntriesSha256": "20dbf06c73510ee9d652f1e747273bc042ef1612649328c1a6a50a1d3c869c28",
    "current": {
      "bytes": 4984,
      "sha256": "6f918d8653c652eee9d3523de08c67b3d6d3a2a336cd3d32255c2f1f6cd3b6bc",
      "gitBlobSha1": "e89b1f24e38f1b2ddcbbace3a5d3cb284bb95dd6"
    },
    "predecessor": {
      "bytes": 4986,
      "sha256": "57133ef4aec61d4fae7f39724fe9d06f04a167743ba52b8f63df41f5ed1d4a52",
      "gitBlobSha1": "6c7bc7d2258539e334523c8c213e8e2764dd7cae"
    },
    "inverseEdits": [
      {
        "offset": 698,
        "afterBytes": 12,
        "beforeUtf8": " = String.raw`"
      }
    ]
  },
  {
    "file": "workers-ts/src/migrations/presaleDeliveryOutbox.ts",
    "index": 2724,
    "chunkStart": 2720,
    "chunkEntriesSha256": "20dbf06c73510ee9d652f1e747273bc042ef1612649328c1a6a50a1d3c869c28",
    "current": {
      "bytes": 3900,
      "sha256": "c77a2cd81bd0ab6dce8f60ebb2c7ed696a185d5a76a5fd93a88f8712ae6d40fb",
      "gitBlobSha1": "dfff44363bf712b3384ef5b13133b25c0b4dfc01"
    },
    "predecessor": {
      "bytes": 3902,
      "sha256": "83123842973fb56e37e244020f21db3bf1247338910fdcf389d911699c38c847",
      "gitBlobSha1": "cce86f11f2915fa1f38714c247926bd4d4dbf4d0"
    },
    "inverseEdits": [
      {
        "offset": 117,
        "afterBytes": 12,
        "beforeUtf8": " = String.raw`"
      }
    ]
  }
]);
// The original App inventory records this service byte for byte. Recreate
// that one historical input without changing its live menu projection.
const menuRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-user-center-menu-predecessor-20261211.json'));
if(sha(menuRaw)!=='3000236d9f72dfcfcdedd08ab49bb91c3252bc4e735b65b91c60d8f1ebe12e41')throw Error('App user center menu historical proof differs');
const menuService=immutable(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(menuRaw)) as ObservedByteEdits);
if(menuService.file!=='workers-ts/src/services/content/UserCenterDesignReadService.ts'
  ||menuService.index!==3323||menuService.chunkStart!==3296)throw Error('App user center menu scope differs');
// The contract, HTTP controller and service each occupied a different
// immutable App inventory chunk before the combination reads were added.
const combinationRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-combination-predecessors-20261211.json'));
if(sha(combinationRaw)!=='b7ada12d87db51a69ed407bea6023b37fdd1339fe0dd7fe55c1c2030161dcc4f')throw Error('App combination historical proof differs');
const combinationProof=immutable(JSON.parse(decodeMembershipAuditBytes(combinationRaw)) as {
 predecessorCommit:string;predecessorTree:string;members:ObservedByteEdits[];
});
if(combinationProof.predecessorCommit!=='cbd4103a0651ebaa7da92cb4b5988a0f205e2a71'
 ||combinationProof.predecessorTree!=='73e326b36af2c567a27f8079c6b7b360b00a2465'
 ||JSON.stringify(combinationProof.members.map(row=>row.index))!=='[1791,2318,3114]')
 throw Error('App combination historical scope differs');
// The QR visitor projection also needs the prior typed-selection inverse.
type OperationMember = ObservedByteEdits & {
 priorSelection?: Pick<ObservedByteEdits, 'current'|'predecessor'|'inverseEdits'> & {commit:string};
};
const operationsRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-legacy-operations-predecessors-20261211.json'));
if(sha(operationsRaw)!=='74d82195f2eb472be181d5b8dc1e1a9fc098f6a2cbe383281ffceb942c2028b5')throw Error('App legacy operations historical proof differs');
const operationsProof=immutable(JSON.parse(decodeMembershipAuditBytes(operationsRaw)) as {
 predecessorCommit:string;predecessorTree:string;members:OperationMember[];
});
if(operationsProof.predecessorCommit!=='ed9f12727f793abb7ced65de568c4eb1f739dde0'
 ||operationsProof.predecessorTree!=='730350879f2defda205f37cd765ea88b9aaa7a80'
 ||JSON.stringify(operationsProof.members.map(row=>row.index))!=='[2311,2317,2330,2345,2378,2379,2400,2401,2402,2408,2409,2411,2435,2465,3012,3021,3115,3119,3120,3122,3154,3171,3181,3182,3190,3206,3210,3234,3249,3250,3259,3265,3267,3268,3270,3275,3281,3286,3309,3323,3367,3382,3383,3392,3399,3458,3523,3528,3649,3697,3767,4175,4181,4190,4204,4213]')
 throw Error('App legacy operations historical scope differs');
// App member 3012 has its own checkpoint and an older, separately signed
// operation image. Verify each route addition before reading the invoice image.
const {projectD336Integration}=createRequire(import.meta.url)('./adminProductShippingTemplateHistoricalInput.cjs') as {
 projectD336Integration(file:string,source:string):string;
};
const {projectSupplierMainRoute,projectSupplierTemplatesRoutePredecessor,projectSupplierCopyrightRoutePredecessor,projectSupplierSheetInfoRoutePredecessor}=createRequire(import.meta.url)('./supplierOwnedMetadataRoutePredecessor.cjs') as {
 projectSupplierMainRoute(file:string,source:string):string;
 projectSupplierTemplatesRoutePredecessor(file:string,source:string):string;
 projectSupplierCopyrightRoutePredecessor(file:string,source:string):string;
 projectSupplierSheetInfoRoutePredecessor(file:string,source:string):string;
};
const supplierRouteCurrent:Image={
 bytes:28588,sha256:'4977a0dbfef3f80acac653000fa3c899f7f4c0d1e42e882ea574c0e51c014f6b',
 gitBlobSha1:'c8f5b032965f423a6afbcd652c581ce2d621e85b',
};
const supplierCopyrightRoute:Image={
 bytes:28432,sha256:'550f16deec5ead332452f14eb02e5e9d8fd209871fe6fc87c067f5af96fcf300',
 gitBlobSha1:'59c59bbcf104273295265cf9b233c3b8d448bc9d',
};
const supplierSheetRoute:Image={
 bytes:28210,sha256:'aaeba193ee5d11f9d35541193993b507c7e7931b8cb2e7327ff0710544229f17',
 gitBlobSha1:'479b3a12176b64d9835d89ddc523a6d6ae31bea0',
};
// The order page also needs its earlier virtual-delivery selection. The
// video service already matched the signed App catalog at the parent commit.
const supplierRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-supplier-order-video-predecessors-20261212.json'));
if(sha(supplierRaw)!=='086f65bb0ee382c06207d6ceac20ab96e1e7dedf7c3ec4bb4a01a0fb38104786')throw Error('App supplier historical proof differs');
const supplierProof=immutable(JSON.parse(decodeMembershipAuditBytes(supplierRaw)) as {
 schema:string;predecessorCommit:string;predecessorTree:string;members:OperationMember[];
});
if(supplierProof.schema!=='app-supplier-order-video-predecessors/v1'
 ||supplierProof.predecessorCommit!=='6f452458da285b221c065b53fdf7bc25831c1440'
 ||supplierProof.predecessorTree!=='1b6cb33fd55542d42bfb465850799234f89e48c5'
 ||JSON.stringify(supplierProof.members.map(row=>[row.file,row.index,row.chunkStart]))!==JSON.stringify([
  ['view/supplier-ts/src/pages/Orders.vue',1022,992],
  ['workers-ts/src/services/supplier/SupplierVideoAuthority.ts',3708,3680],
 ])
 ||supplierProof.members.some(row=>!row.inverseEdits.length)
 ||JSON.stringify(supplierProof.members[0]!.priorSelection?.current)!==JSON.stringify(supplierProof.members[0]!.predecessor)
 ||supplierProof.members[1]!.priorSelection)
 throw Error('App supplier historical scope differs');
const permissionRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-supplier-permission-predecessor-20261212.json'));
if(sha(permissionRaw)!=='696620bebc71e282d12d2fe40fad613d0637993f064030571aec52892e0d41f9')throw Error('App supplier permission proof differs');
const permissionProof=immutable(JSON.parse(decodeMembershipAuditBytes(permissionRaw)) as {
 schema:string;predecessorCommit:string;predecessorTree:string;members:OperationMember[];
});
const permissionMember=permissionProof.members[0]!;
if(permissionProof.schema!=='app-supplier-permission-predecessor/v1'
 ||permissionProof.predecessorCommit!=='de357bb33edce3a926cf7a710271836832d02c3e'
 ||permissionProof.predecessorTree!=='ef7edfc4acdb5449a63076dce287631cdf46ee85'
 ||permissionProof.members.length!==1||permissionMember.file!=='workers-ts/src/services/supplier/SupplierPermissionService.ts'
 ||permissionMember.index!==3656||permissionMember.chunkStart!==3648||permissionMember.inverseEdits.length!==2
 ||JSON.stringify(permissionMember.priorSelection?.current)!==JSON.stringify(permissionMember.predecessor))
 throw Error('App supplier permission scope differs');

// Restore the exact d226383e parent. The settings and ERP sources already
// match the App inventory there. Supplier permissions need one older proof.
function directParent(slug:string,pin:string,file:string,index:number,edits:number):OperationMember{
 const raw=readFileSync(resolve(import.meta.dirname,`../fixtures/app-${slug}-predecessor-20261212.json`));
 if(sha(raw)!==pin)throw Error('App '+slug+' historical proof differs');
 const parent=immutable(JSON.parse(decodeMembershipAuditBytes(raw)) as typeof permissionProof);
 const row=parent.members[0]!;
 if(parent.schema!==`app-${slug}-predecessor/v1`
  ||parent.predecessorCommit!=='960a8ea395cec1877cd333a1f765853078c3966f'
  ||parent.predecessorTree!=='70c49690d24c1006d006979365203a95998924d0'
  ||parent.members.length!==1||row.file!==file||row.index!==index
  ||row.chunkStart!==index-index%proof.chunkSize||row.inverseEdits.length!==edits||row.priorSelection)
  throw Error('App '+slug+' historical scope differs');
 return row;
}
const settingsMember=directParent('supplier-settings','37651a7762b7c9f0d1e687bdc02cd70ec8e9ecc45acaabfc404b64c446f9c1ce',
 'view/supplier-ts/src/pages/Settings.vue',1035,21);
const erpFactsMember=directParent('erp-provider-facts','34645a3b918bda83b141b336650ce24f413d629c5c965d9fe6281bd796e2ec73',
 'workers-ts/src/services/erp/ErpProviderFacts.ts',3378,3);
const saveMember=directParent('supplier-config-save','97b9699e285dd5d77b3e10ac4b8ea7db1d95095d36c64c5e11e389caf7814c35',
 permissionMember.file,3656,3);
if(JSON.stringify(saveMember.predecessor)!==JSON.stringify(permissionMember.current)
 ||saveMember.chunkEntriesSha256!==permissionMember.chunkEntriesSha256)throw Error('App supplier config parent differs');
const editedMember = (file:string,chunkStart:number) =>
 pickingDdlProof.members.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? combinationProof.members.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? operationsProof.members.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? supplierProof.members.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? [settingsMember,erpFactsMember,saveMember].find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? outboxMembers.find(row=>row.file===file && row.chunkStart===chunkStart);

function projectObservedByteEdits(native:Uint8Array,row:OperationMember,label:string):Buffer{
 if(!matches(native,row.current))throw Error('App '+label+' complete current source differs');
 const parts:Uint8Array[]=[];
 let cursor=0;
 for(const {offset,afterBytes,beforeUtf8} of row.inverseEdits){
  if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(afterBytes)||offset<cursor||afterBytes<0
    ||offset+afterBytes>native.length||(!afterBytes&&!beforeUtf8))
   throw Error('App '+label+' inverse boundaries differ');
  parts.push(native.subarray(cursor,offset),Buffer.from(beforeUtf8));
  cursor=offset+afterBytes;
 }
 const predecessor=Buffer.concat([...parts,native.subarray(cursor)]);
 if(!matches(predecessor,row.predecessor))throw Error('App '+label+' complete predecessor source differs');
 if(row===saveMember)return projectObservedByteEdits(predecessor,permissionMember,'supplier permission');
 if(row.file===menuService.file&&row!==menuService){
  if(row.index!==menuService.index||row.chunkStart!==menuService.chunkStart||row.priorSelection)
   throw Error('App user center menu predecessor scope differs');
  return projectObservedByteEdits(predecessor,menuService,'user center menu');
 }
 if(row.priorSelection){
  const selected = (row.file==='workers-ts/src/routes/supplierapi.ts' && row.index===3012)
      || (row.file===permissionMember.file && row.index===3656)
    ? '3bff515e1af0eedb73d796e2e9ab1fc85520cd5a'
    : row.file==='view/supplier-ts/src/pages/Orders.vue' && row.index===1022
    ? '1bba8bfa775040f08dfb4b3d76e9024b9347db03'
    : row.file==='workers-ts/src/services/wechat/WechatQrcodeAdminService.ts' && row.index===3767
    ? '34394ce5e8de675c6fd6175683155bc37cf80712'
    : (row.file==='workers-ts/src/services/out/OutApiService.ts' && row.index===3523)
      || (row.file==='workers-ts/src/services/kefu/KefuRealtimeService.ts' && row.index===3392)
      || (row.file==='workers-ts/src/services/order/OrderNotificationAdminService.ts' && row.index===3458)
      || (row.file==='workers-ts/src/services/admin/AdminUserListService.ts' && row.index===3286)
      || (row.file==='workers-ts/src/controllers/api/v1/AdminProductCategoryStyleController.ts' && row.index===2378)
      || (row.file==='workers-ts/src/controllers/api/v1/AdminProductDetailDesignController.ts' && row.index===2379)
      ? '0cae32bda15d3bf4f68ca507fcb1174e6b58fa87' : null;
  if(!selected||row.priorSelection.commit!==selected)throw Error('App historical selection scope differs');
  return projectObservedByteEdits(predecessor,{...row,...row.priorSelection,priorSelection:undefined},'historical selection');
 }
 return predecessor;
}

const cityTimestampMember = (file:string,chunkStart:number) =>
 chunkStart===cityTimestampChunk.start?cityTimestampChunk.members.find(member=>member.file===file):undefined;
// The test runner config has distinct physical, checkpoint and App versions.
// Reuse the Store proof for the same two edits on the checkpoint bytes.
const runnerConfig = {
 file:'workers-ts/vitest.config.ts', index:5923, chunkStart:5920,
 chunkEntriesSha256:'f3a94b6109472f15c97280733e0b22213caeb0bf247754990a4931fe16827027',
 native:{bytes:4442,sha256:'d02332818aefb724c00e07e60f4ad77580d94fab97e7bc7426ac75c7d36f4690',
  gitBlobSha1:'d8411f6a2dd22da2404945b53d0e744971c1c94e'},
} as const;
const isRunnerConfig = (file:string,start:number) => file===runnerConfig.file && start===runnerConfig.chunkStart;
// These nine unchanged checkpoint reads have reviewed inverses that end
// exactly at their App inventory images. The live and checkpoint readers
// retain their own source views for every other consumer.
const routeApi='view/admin-ts/src/api/enterpriseWechat.ts';
const rechargeOrders='view/admin-ts/src/pages/finance/RechargeOrders.vue';
const sourceChunks = [
 {start:224,digest:'05e38f9775928b34635a3584175b1489a6555dcf4679be5449661fa7bb447498',
  members:[{index:230,file:routeApi}]},
 {start:416,digest:'9e38bac80f4787e0e5c4ff60d51f158ffde5fd712bf3f82f439b8b1fd6fede1b',
  members:[{index:436,file:rechargeOrders}]},
 {start:736, digest:'06ab2fe7027f9cf03daf194b93fb34bf63901669b4c32d50db0ed905a8629d6d', members:[
  {index:736,file:'view/common/orderListState.ts'},
  {index:763,file:'view/common/seckillPurchase.ts'},
 ]},
 {start:1152,digest:'1f4cdc0cd207b4326b4da997cf4644549e52e879a086ad9d36beab3c453ce59d', members:[
  {index:1172,file:'view/uniapp-ts/scripts/diy-navigation-runtime.test.cjs'},
  {index:1174,file:'view/uniapp-ts/scripts/diy-page-state-runtime.test.cjs'},
  {index:1181,file:'view/uniapp-ts/scripts/diy-state-widgets-runtime.test.cjs'},
 ]},
 {start:3904,digest:'64f391158647b9f7e81d68c09c8e9641d33d05fa67bb6d5f8f34934acf73815f', members:[
  {index:3913,file:'workers-ts/test/admin-fab-settings.test.ts'},
 ]},
 {start:4928,digest:'d67570e8b508d38557ca9a3d343da16225965e2eb5385cad8dccbec8e9b7ad6e', members:[
  {index:4945,file:'workers-ts/test/integral-storefront-compatibility.test.ts'},
 ]},
] as const;
function reviewedSourceImage(file:string,checkpoint:Uint8Array) {
 if(file===routeApi)return projectReviewedRouteTailReportSource(file,Buffer.from(checkpoint));
 if(file===rechargeOrders){
  const row=membershipLiveAuditProof.sourceChanges.find(item=>item.file===file);
  if(!row?.dated)throw Error('App recharge orders historical source absent');
  return reverseMembershipAuditInput(Buffer.from(checkpoint),row,row.dated);
 }
 return projectMigrationMergeInput(file,decodeMembershipAuditBytes(checkpoint));
}
function sourceMember(file:string,chunkStart:number) {
 const chunk=sourceChunks.find(row=>row.start===chunkStart);
 const member=chunk?.members.find(row=>row.file===file);
 return chunk&&member?{index:member.index,chunkEntriesSha256:chunk.digest}:undefined;
}
export const isAppObservedUnchangedHistoricalSource=(file:string,chunkStart:number):boolean =>
 isRunnerConfig(file,chunkStart)||(file===proof.file&&chunkStart===proof.chunkStart)||cityTimestampMember(file,chunkStart)!==undefined
 ||editedMember(file,chunkStart)!==undefined||cityManifestMember(file,chunkStart)!==undefined||sourceMember(file,chunkStart)!==undefined;
function matches(bytes:Uint8Array,image:Image):boolean{
 return bytes.byteLength===image.bytes&&sha(bytes)===image.sha256&&blob(bytes)===image.gitBlobSha1;
}
function projectTimestampPredecessor(native:Uint8Array,row:TimestampInverse,label:string):Buffer{
 if(!matches(native,row.current))throw Error('App '+label+' complete current source differs');
 const bytes=Buffer.from(native),parts:Buffer[]=[];
 let cursor=0;
 for(const {offset,afterUtf8,beforeUtf8} of row.inverseEdits){
  const after=Buffer.from(afterUtf8),before=Buffer.from(beforeUtf8);
  if(!Number.isSafeInteger(offset)||offset<cursor||offset+after.length>bytes.length
    ||(!after.length&&!before.length)||!bytes.subarray(offset,offset+after.length).equals(after))
   throw Error('App '+label+' exact inverse differs');
  parts.push(bytes.subarray(cursor,offset),before);
  cursor=offset+after.length;
 }
 const predecessor=Buffer.concat([...parts,bytes.subarray(cursor)]);
 if(!matches(predecessor,row.predecessor))throw Error('App '+label+' complete predecessor source differs');
 return predecessor;
}

export function projectAppObservedUnchangedDigest(file:string,chunkStart:number,native:Uint8Array,checkpoint:Uint8Array,
 original:OriginalObservedCatalog,candidate=appObservedUnchangedPredecessorProof):string{
 inventory(candidate);
 if(!isAppObservedUnchangedHistoricalSource(file,chunkStart))
  throw Error('App observed unchanged file not in exact chunk scope');
 const reviewedCityTimestamp=cityTimestampMember(file,chunkStart);
 const edited=editedMember(file,chunkStart);
 const cityManifest=cityManifestMember(file,chunkStart);
 const config=isRunnerConfig(file,chunkStart)?runnerConfig:undefined;
 const source=sourceMember(file,chunkStart);
 const reviewed=edited??cityManifest??reviewedCityTimestamp??config??source;
 if(reviewed){
  const label=source?'historical input':config?'runner config':edited===menuService?'user center menu':
    edited===settingsMember?'supplier settings':edited===erpFactsMember?'ERP provider facts':
    edited && operationsProof.members.includes(edited)?'legacy operations':
    edited && (edited===saveMember||supplierProof.members.includes(edited))?'supplier':
    edited && combinationProof.members.includes(edited)?'combination':edited?'picking and DDL':cityManifest?'city manifest':'city timestamp';
  if(config && !matches(native,config.native))throw Error('App runner config complete native image differs');
  // The controller and user directory readers have already restored the accepted
  // image. The operation layer independently checks every native byte below.
  const editor = operationsProof.members.find(row=>row===edited && (
    (row.index===3286 && row.file==='workers-ts/src/services/admin/AdminUserListService.ts')
    || (row.index===3392 && row.file==='workers-ts/src/services/kefu/KefuRealtimeService.ts')
    || (row.index===2378 && row.file==='workers-ts/src/controllers/api/v1/AdminProductCategoryStyleController.ts')
    || (row.index===2379 && row.file==='workers-ts/src/controllers/api/v1/AdminProductDetailDesignController.ts')
  ));
  if(editor && !matches(native,editor.current))throw Error('App '+label+' complete current source differs');
  // Supplier's D309 checkpoint removes the Hono environment type edit.
  // It predates the invoice routes but differs from the App selection at 3bff515e.
  const supplier = operationsProof.members.find(row=>row===edited && row.index===3012 && row.file==='workers-ts/src/routes/supplierapi.ts');
  const mainRoute=supplier ? Buffer.from(projectSupplierMainRoute(file,Buffer.from(native).toString('utf8'))) : native;
  if(supplier && !matches(mainRoute,supplierRouteCurrent))throw Error('App '+label+' complete current source differs');
  const copyrightInput=supplier
   ? Buffer.from(projectSupplierTemplatesRoutePredecessor(file,decodeMembershipAuditBytes(mainRoute))) : native;
  if(supplier && !matches(copyrightInput,supplierCopyrightRoute))throw Error('App '+label+' copyright input differs');
  const sheetInput=supplier
   ? Buffer.from(projectSupplierCopyrightRoutePredecessor(file,decodeMembershipAuditBytes(copyrightInput))) : native;
  if(supplier && !matches(sheetInput,supplierSheetRoute))throw Error('App '+label+' sheet input differs');
  const operationInput=supplier
   ? Buffer.from(projectSupplierSheetInfoRoutePredecessor(file,decodeMembershipAuditBytes(sheetInput)))
   : native;
  if(supplier && !matches(operationInput,supplier.current))throw Error('App '+label+' complete current source differs');
  if(!config && (supplier
    ? !matches(checkpoint,{bytes:27221,sha256:'a4c8b281507572139752a61223b5f5c907e8801463896181a73dac8daff16944',gitBlobSha1:'1eb6bd136a1930f215f44b514821b52a36898457'})
    : editor ? !editor.priorSelection || !matches(checkpoint,editor.priorSelection.predecessor)
    : !Buffer.from(native).equals(Buffer.from(checkpoint))))
   throw Error('App '+label+' native and checkpoint images differ');
  const acceptedInput=edited===saveMember ? Buffer.from(projectD336Integration(file,Buffer.from(native).toString('utf8'))) : operationInput;
  const predecessor=config?reverseAdminStoreCheckpointSource(file,decodeMembershipAuditBytes(checkpoint)):
    source?reviewedSourceImage(file,checkpoint):
    edited?projectObservedByteEdits(acceptedInput,edited,label):
    cityManifest?projectTimestampPredecessor(native,cityManifest,label):
    file===runnerFile?projectTimestampPredecessor(native,runnerProof,'city timestamp runner'):projectCityTimestampManifestPredecessor(native);
  const digest=sha(predecessor),entries=Object.entries(original.observed_unchanged);
  const member=entries[reviewed.index];
  const chunkDigest=source?.chunkEntriesSha256??config?.chunkEntriesSha256??edited?.chunkEntriesSha256??cityManifest?.chunkEntriesSha256??cityTimestampChunk.entriesSha256;
  if(entries.length!==candidate.observedCount||sha(JSON.stringify(entries))!==candidate.observedEntriesSha256
    ||reviewed.index<chunkStart||reviewed.index>=chunkStart+candidate.chunkSize
    ||sha(JSON.stringify(entries.slice(chunkStart,chunkStart+candidate.chunkSize)))!==chunkDigest
    ||member?.[0]!==file||member?.[1]!==digest)
   throw Error('App '+label+' original proof inventory differs');
  return digest;
 }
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
