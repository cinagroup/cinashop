/** Test-only digest projections for exact observed-unchanged members.
 * Real source reads and the existing App proof inventory stay unchanged. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {applyObservedInverse,reverseAdminStoreCheckpointSource} from './adminStoreCheckpointSourceBinding';
import {projectAdminLegacyOperationsPredecessor,projectReadAssemblyPredecessor} from './adminProductShippingTemplateAdminAudit';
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
// Both files differ from the App inventory before this catalog migration.
const neighborsRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-out-payment-predecessors-20261219.json'));
if(sha(neighborsRaw)!=='b8e63a4e24f545469b68cb68365a19f6eca9a4245d1573d3489866864c63212e')
 throw Error('App chunk 3520 historical proof differs');
const neighbors=immutable(JSON.parse(decodeMembershipAuditBytes(neighborsRaw)) as Array<ObservedByteEdits & {
 predecessorCommit:string;predecessorTree:string;
}>);
const [productProof,payerProof]=neighbors;
if(neighbors.length!==2 || neighbors.some(row=>row.chunkStart!==3520)
 ||productProof.predecessorCommit!=='3bff515e1af0eedb73d796e2e9ab1fc85520cd5a'
 ||productProof.predecessorTree!=='351e8832da3c9b5eabe71a782cf874b467054a0b'
 ||productProof.index!==3526 ||productProof.file!=='workers-ts/src/services/out/OutProductService.ts'
 ||payerProof.predecessorCommit!=='0cae32bda15d3bf4f68ca507fcb1174e6b58fa87'
 ||payerProof.predecessorTree!=='b137360486f2d176e35e869a37a907f4d488608f'
 ||payerProof.index!==3545 ||payerProof.file!=='workers-ts/src/services/payment/WechatPaymentIdentity.ts')
 throw Error('App chunk 3520 historical scope differs');
// Only the other six native images in the notification service's chunk
// require an inverse. OrderRewardService already uses the accepted merge view.
const orderRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-order-notification-predecessors-20261219.json'));
if(sha(orderRaw)!=='fd25013f6d505bf8d726c8cfffd785fb37f79a54d8541ebb8b35233235e1df86')
 throw Error('App chunk 3456 notification proof differs');
const orderMembers=immutable(JSON.parse(decodeMembershipAuditBytes(orderRaw)) as Array<typeof neighbors[number] & {checkpoint:Image}>);
// Two PC dependency updates share the Kefu router's App chunk. Their
// checkpoint views already undo one later update. Bind both images separately.
// Independent changes to checkout and order pages in the same signed App chunk.
const storeLoginRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-store-login-neighbors-20261220.json'));
if(sha(storeLoginRaw)!=='496eb8c2d2b5056c3b69b794bd0edb2cb6801e747766d571ce8fe3d4dc261832')
 throw Error('App store login neighbor proof differs');
const storeLoginNeighbors=immutable(JSON.parse(decodeMembershipAuditBytes(storeLoginRaw)) as typeof orderMembers);
const storeLoginFiles=[
  [1568,'goods/detail.vue'],
  [1569,'goods/list.vue'],
  [1570,'goods/productCommunity.vue'],
  [1573,'merchant/delivery.vue'],
  [1576,'merchant/orders.vue'],
  [1580,'order/confirm.vue'],
  [1581,'order/express.vue'],
  [1582,'order/list.vue'],
  [1585,'order/refundDetail.vue'],
  [1587,'order/reply.vue'],
  [1589,'user/address.vue'],
  [1591,'user/balanceLogs.vue'],
  [1596,'user/couponCenter.vue'],
] as const;
if(storeLoginNeighbors.length!==storeLoginFiles.length || storeLoginNeighbors.some((row,i)=>{
 const earlier=[1568,1570,1585].includes(row.index);
 return row.chunkStart!==1568 || row.index!==storeLoginFiles[i][0]
   || row.file!=='view/uniapp-ts/src/pages/'+storeLoginFiles[i][1]
   || row.predecessorCommit!==(earlier?'86bef76eec5cf0c261097da72efcda22f1ff543b':'3bff515e1af0eedb73d796e2e9ab1fc85520cd5a')
   || row.predecessorTree!==(earlier?'edca4f82a05e63729386916e360560f656ebdc0a':'351e8832da3c9b5eabe71a782cf874b467054a0b');
})) throw Error('App store login neighbor scope differs');
const supplierLoginRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-supplier-login-neighbors-20261220.json'));
if(sha(supplierLoginRaw)!=='cdb8292d4873b205c03c0be562208a14b85c418318cd64ca092aab9b28609403')
 throw Error('App supplier login neighbor proof differs');
const supplierLoginNeighbors=immutable(JSON.parse(decodeMembershipAuditBytes(supplierLoginRaw)) as typeof orderMembers);
const supplierLoginFiles=[
 'view/supplier-ts/src/api/productCopy.ts','workers-ts/src/dao/BaseDao.ts',
 'workers-ts/src/services/supplier/SupplierUnpaidOrderEditEffects.ts',
 'workers-ts/src/services/supplier/SupplierUnpaidOrderEditService.ts',
];
if(supplierLoginNeighbors.length!==4 || supplierLoginNeighbors.some((row,i)=>
 row.chunkStart!==[960,2496,3680,3680][i] || row.index!==[961,2526,3704,3707][i] || row.file!==supplierLoginFiles[i]
 || row.predecessorCommit!=='3bff515e1af0eedb73d796e2e9ab1fc85520cd5a'
 || row.predecessorTree!=='351e8832da3c9b5eabe71a782cf874b467054a0b'))
 throw Error('App supplier login neighbor scope differs');
const serviceLoginRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-service-login-neighbors-20261220.json'));
if(sha(serviceLoginRaw)!=='e9211966a49192657e70cc0cf2c57808721cc18be9bec31a5e2944549fd7fd96')
 throw Error('App service login neighbor proof differs');
const serviceLoginNeighbors=immutable(JSON.parse(decodeMembershipAuditBytes(serviceLoginRaw)) as typeof orderMembers);
if(serviceLoginNeighbors.length!==2 || serviceLoginNeighbors.some((row,i)=>
 row.chunkStart!==800 || row.index!==821+i || row.file!==['view/pc-ts/package-lock.json','view/pc-ts/package.json'][i]
 || row.predecessorCommit!=='86bef76eec5cf0c261097da72efcda22f1ff543b'
 || row.predecessorTree!=='edca4f82a05e63729386916e360560f656ebdc0a'))
 throw Error('App service login neighbor scope differs');
const orderNames=['OrderNotificationDeliveryService','OrderNotificationOutboxService','OrderOutboxService',
 'OrderPaidOutboxQueueConsumer','OrderPromotionGiftRefund','OrderQueueDeadLetterService'];
if(orderMembers.length!==orderNames.length || orderMembers.some((row,i)=>{
 const base=i<3?productProof:i<5?payerProof:{
  predecessorCommit:'d715da71abf6ce6f3dba6f2ee1b57e143744ebe3',predecessorTree:'1d5591a680c513774299498902a6cf4422f84157',
 };
 return row.chunkStart!==3456 || row.index!==[3459,3460,3461,3462,3463,3466][i]
   ||row.file!=='workers-ts/src/services/order/'+orderNames[i]+'.ts'
   ||row.predecessorCommit!==base.predecessorCommit ||row.predecessorTree!==base.predecessorTree;
}))throw Error('App chunk 3456 notification scope differs');
// The category controller and service share two inventory chunks with these
// three earlier edits. All three checkpoint readers still return native bytes.
const categoryRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-category-neighbors-20261219.json'));
if(sha(categoryRaw)!=='69eff2ea81ca7ca28aad16e4f5fff328148b61c5f628622b3d602f8b06edc534')
 throw Error('App category neighbor proof differs');
const categoryMembers=immutable(JSON.parse(decodeMembershipAuditBytes(categoryRaw)) as typeof orderMembers);
const categoryScope=[
 [2398,2368,'workers-ts/src/controllers/api/v1/AdminRefundOperationController.ts'],
 [3203,3200,'workers-ts/src/services/admin/AdminPointStatisticService.ts'],
 [3216,3200,'workers-ts/src/services/admin/AdminProductFictitiousReplyService.ts'],
] as const;
if(categoryMembers.length!==categoryScope.length || categoryMembers.some((row,i)=>{
 const [index,chunk,file]=categoryScope[i];
 return row.index!==index || row.chunkStart!==chunk || row.file!==file
   ||row.predecessorCommit!==productProof.predecessorCommit ||row.predecessorTree!==productProof.predecessorTree
   ||row.current.bytes!==row.checkpoint.bytes ||row.current.sha256!==row.checkpoint.sha256
   ||row.current.gitBlobSha1!==row.checkpoint.gitBlobSha1;
}))throw Error('App category neighbor scope differs');
// The inventory page, application mount and SKU service share their original
// groups with these earlier changes. Verify all 32 members in each group.
const inventoryRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-inventory-neighbors-20261219.json'));
if(sha(inventoryRaw)!=='55758c07618f20153cfb940b71f9b6e256baba05184ff737ac0a23b8f7f917ff')
 throw Error('App inventory neighbor proof differs');
type HistoricalMember = typeof orderMembers[number] & {
 appOriginal?:Pick<ObservedByteEdits,'current'|'predecessor'|'inverseEdits'>;
};
const inventoryMembers=immutable(JSON.parse(decodeMembershipAuditBytes(inventoryRaw)) as HistoricalMember[]);
const inventoryScope=[
 [480,480,'view/admin-ts/src/pages/order/OrderDetail.vue'],
 [481,480,'view/admin-ts/src/pages/order/OrderList.vue'],
 [497,480,'view/admin-ts/src/pages/refund/RefundList.vue'],
 [2323,2304,'workers-ts/src/controllers/api/v1/AdminController.ts'],
 [2334,2304,'workers-ts/src/controllers/api/v1/AdminEnterpriseWechatController.ts'],
 [3605,3584,'workers-ts/src/services/store/ManagerOrderOperationRequest.ts'],
 [3609,3584,'workers-ts/src/services/store/StoreManagerOrderOperationService.ts'],
 [3739,3712,'workers-ts/src/services/user/UserFinanceService.ts'],
 [3742,3712,'workers-ts/src/services/user/UserSegmentationService.ts'],
 [2476,2464,'workers-ts/src/controllers/api/v1/StoreOrderWriteoffController.ts'],
 [2495,2464,'workers-ts/src/controllers/out/OutApiController.ts'],
 [470,448,'view/admin-ts/src/pages/operations/EnterpriseWechat.vue'],
 [3748,3744,'workers-ts/src/services/user/WithdrawalEffectsService.ts'],
 [3771,3744,'workers-ts/src/services/work/EnterpriseWechatCatalogService.ts'],
 [3775,3744,'workers-ts/src/services/work/EnterpriseWechatContextService.ts'],
 [3758,3744,'workers-ts/src/services/wechat/WechatCallbackService.ts'],
 [3765,3744,'workers-ts/src/services/wechat/WechatNotificationProvider.ts'],
] as const;
if(inventoryMembers.length!==inventoryScope.length || inventoryMembers.some((row,i)=>{
 const [index,chunk,file]=inventoryScope[i];
 // The notification reader first restores d715da71. Both files then go back
 // to 3bff515e and select the complete signed WeChat base after_source.
 const selected=index===3758?'8c268bc238d98d9fdae73d71969f03713c69db716f08c995e00696a21747caad':
   index===3765?'3c2bfb9cdf333b3941ba75ee09762b5eb70ef75f8595e44aeae70a39fcf9d463':undefined;
 if(!!selected!==!!row.appOriginal || row.appOriginal && (row.appOriginal.predecessor.sha256!==selected ||
   row.appOriginal.current.sha256!==row.predecessor.sha256))return true;
 const checkpoint=index===3765?{bytes:14315,sha256:'9326581bd3c1f6ffb61ffe701ed2f92e04b628223373e6efdf38865a4655860b',
   gitBlobSha1:'ea3493574e318b99206093d9a9952b34de4f9396'}:index===3739?{bytes:29166,sha256:'579acce5c93f7dc019c832d554eacbfef4d407f4a57c6f485a380283a17db68d',
   gitBlobSha1:'644af140b60b2dcb318f20823fd97d862a98ee7f'}:index===3605?{bytes:15858,sha256:'11f6cac14d5a2c06ac3adafdfd2644547ec21d69afdc37d1eb65093b6245a6ee',
   gitBlobSha1:'d802f226f86dde170f444d328c5189b025692eca'}:row.current;
 return row.index!==index || row.chunkStart!==chunk || row.file!==file
   ||row.predecessorCommit!==productProof.predecessorCommit ||row.predecessorTree!==productProof.predecessorTree
   ||checkpoint.bytes!==row.checkpoint.bytes ||checkpoint.sha256!==row.checkpoint.sha256
   ||checkpoint.gitBlobSha1!==row.checkpoint.gitBlobSha1;
}))throw Error('App inventory neighbor scope differs');
// The login middleware and services share these 32-file chunks with older
// product, DI, CORS and refund revisions. The env checkpoint still includes
// five later additions for financial / cashier bindings and live scheduling.
const loginRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-login-neighbors-20261219.json'));
if(sha(loginRaw)!=='78ee797c18ad004c1a94880d448a78ad679e83ccbb81ce721f9b13103ffae751')
 throw Error('App login neighbor proof differs');
const loginMembers=immutable(JSON.parse(decodeMembershipAuditBytes(loginRaw)) as HistoricalMember[]);
const loginScope=[
 [2535,'dao/product/StoreProductDao'],[2547,'env'],[2549,'lib/di'],[2557,'middleware/cors'],
 [3078,'services/activity/ProductCouponService'],[3088,'services/activity/StoreIntegralOrderService'],
 [3091,'services/activity/V2CouponCompatibilityService'],[3240,'services/admin/AdminRefundDecisionService'],
 [3241,'services/admin/AdminRefundOperationLedger'],
] as const;
if(loginMembers.length!==loginScope.length || loginMembers.some((row,i)=>{
 const [index,path]=loginScope[i];
 const env=index===2547;
 const base=env?{predecessorCommit:'d715da71abf6ce6f3dba6f2ee1b57e143744ebe3',
   predecessorTree:'1d5591a680c513774299498902a6cf4422f84157'}:productProof;
 const checkpoint=env?row.predecessor:row.current;
 return row.file!=='workers-ts/src/'+path+'.ts' || row.index!==index || row.chunkStart!==index-index%32
   || row.predecessorCommit!==base.predecessorCommit || row.predecessorTree!==base.predecessorTree
   || row.checkpoint.sha256!==checkpoint.sha256 || row.checkpoint.gitBlobSha1!==checkpoint.gitBlobSha1
   || row.checkpoint.bytes!==checkpoint.bytes || !!row.appOriginal!==env
   || (env && (row.appOriginal?.inverseEdits.length!==5 || row.appOriginal.inverseEdits.some(edit=>edit.beforeUtf8!=='')));
}))throw Error('App login neighbor scope differs');
// The QR visitor projection also needs the prior typed-selection inverse.
type OperationMember = ObservedByteEdits & {
 priorSelection?: Pick<ObservedByteEdits, 'current'|'predecessor'|'inverseEdits'> & {commit:string};
};
// ERP callbacks share a historical chunk with division invitations and Kefu
// services. Check both live images before reversing each exact byte change.
const erpRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-neighbors-20261220.json'));
if(sha(erpRaw)!=='975462d24bd26ca6050e5b8405db18dc45bf2e3b57dc6518639d74c47581f7dc')
 throw Error('App ERP neighbor proof differs');
const erpOriginal=immutable(JSON.parse(decodeMembershipAuditBytes(erpRaw)) as typeof orderMembers);
const erpScope=[
 [3369,'division/DivisionStaffInvitePolicy'],[3370,'division/DivisionStaffInviteService'],
 [3378,'erp/ErpProviderFacts'],[3381,'erp/ErpService'],
 [3386,'kefu/KefuFulfillmentService'],[3389,'kefu/KefuOrderService'],
] as const;
if(erpOriginal.length!==erpScope.length || erpOriginal.some((row,i)=>{
 const [index,path]=erpScope[i];
 return row.index!==index || row.chunkStart!==3360 || row.file!=='workers-ts/src/services/'+path+'.ts'
   ||row.predecessorCommit!==productProof.predecessorCommit ||row.predecessorTree!==productProof.predecessorTree
   ||row.current.bytes!==row.checkpoint.bytes ||row.current.sha256!==row.checkpoint.sha256
   ||row.current.gitBlobSha1!==row.checkpoint.gitBlobSha1;
}))throw Error('App ERP neighbor scope differs');
const replayRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-replay-predecessors-20261220.json'));
if(sha(replayRaw)!=='752f045b364e62edbcea1196a4050d9f6a83d5f5713d6d71c79269ccfcc4d62c')
 throw Error('App ERP replay proof differs');
const erpReplay=immutable(JSON.parse(decodeMembershipAuditBytes(replayRaw)) as typeof orderMembers);
if(erpReplay.length!==2 || erpReplay.some((row,i)=>
 row.index!==[3375,3378][i] || row.chunkStart!==3360 || row.chunkEntriesSha256!==erpOriginal[2].chunkEntriesSha256
 ||row.file!=='workers-ts/src/services/erp/'+['ErpOperationService','ErpProviderFacts'][i]+'.ts'
 ||row.predecessorCommit!=='52d2414ddab1a8565319dcebe8543ba0e51bff92'
 ||row.predecessorTree!=='92c9fa55d1cdd338529b903fe2cbfcd689db827a'
 ||JSON.stringify(row.current)!==JSON.stringify(row.checkpoint))
 ||JSON.stringify(erpReplay[1].predecessor)!==JSON.stringify(erpOriginal[2].current))
 throw Error('App ERP replay predecessor scope differs');
const receiptRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-receipt-predecessor-20261220.json'));
if(sha(receiptRaw)!=='4c46a324e75779b4115ed6c07cb5cba02887f7b7f0fd98dee2f348c4b97f0415')
 throw Error('App ERP receipt proof differs');
const receiptRows=immutable(JSON.parse(decodeMembershipAuditBytes(receiptRaw)) as typeof orderMembers);
const erpReceipt=receiptRows[0];
if(receiptRows.length!==1 || erpReceipt.index!==3378 || erpReceipt.chunkStart!==3360
 ||erpReceipt.file!==erpReplay[1].file ||erpReceipt.chunkEntriesSha256!==erpReplay[1].chunkEntriesSha256
 ||erpReceipt.predecessorCommit!=='341c84f6a3cee5bdcc080bdf8e6224cafd0d4ce0'
 ||erpReceipt.predecessorTree!=='34f58521a189f04975b8867d5c2f62568580ea5d'
 ||JSON.stringify(erpReceipt.current)!==JSON.stringify(erpReceipt.checkpoint)
 ||JSON.stringify(erpReceipt.predecessor)!==JSON.stringify(erpReplay[1].current))
 throw Error('App ERP receipt predecessor scope differs');
const stockTimeRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-stock-time-predecessors-20261220.json'));
if(sha(stockTimeRaw)!=='bb5d663daf3d78c07b9117f54205ca6cb8c27d46d88dd0e151450fbeb41f833e')
 throw Error('App ERP inventory time proof differs');
const stockTime=immutable(JSON.parse(decodeMembershipAuditBytes(stockTimeRaw)) as typeof orderMembers);
if(stockTime.length!==2 || stockTime.some((row,i)=>
 row.index!==3381+i || row.chunkStart!==3360 || row.chunkEntriesSha256!==erpOriginal[3].chunkEntriesSha256
 ||row.file!=='workers-ts/src/services/erp/'+['ErpService','ErpStockService'][i]+'.ts'
 ||row.predecessorCommit!=='4f7c6fe9abb199f7f44cb7f4d718c5ca51edf2b3'
 ||row.predecessorTree!=='86ab1f0b5e4a3a3bb7d04fc7342b69e5d94950c5'
 ||JSON.stringify(row.current)!==JSON.stringify(row.checkpoint))
 ||JSON.stringify(stockTime[0].predecessor)!==JSON.stringify(erpOriginal[3].current))
 throw Error('App ERP inventory time scope differs');
const stockLedgerRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-stock-ledger-predecessors-20261220.json'));
if(sha(stockLedgerRaw)!=='6f0801db805cba4c15d72b6463bced777b0a72c066a11708e3c92683f637d099')
 throw Error('App ERP inventory ledger proof differs');
const stockLedger=immutable(JSON.parse(decodeMembershipAuditBytes(stockLedgerRaw)) as typeof orderMembers);
if(stockLedger.length!==2 || stockLedger.some((row,i)=>
 row.index!==[3374,3382][i] || row.chunkStart!==3360 || row.chunkEntriesSha256!==stockTime[1].chunkEntriesSha256
 ||row.file!=='workers-ts/src/services/erp/'+['ErpInput','ErpStockService'][i]+'.ts'
 ||row.predecessorCommit!=='9b67dabd36ec2958e5bf031f598f2503178fd8fa'
 ||row.predecessorTree!=='c2c87125eefc26f180b96be42829a77de8de75db'
 ||JSON.stringify(row.current)!==JSON.stringify(row.checkpoint))
 ||JSON.stringify(stockLedger[1].predecessor)!==JSON.stringify(stockTime[1].current))
 throw Error('App ERP inventory ledger scope differs');
const overlapRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-stock-overlap-predecessor-20261220.json'));
if(sha(overlapRaw)!=='919cd9bad081efc43051df8fde8a6566fa18312d37c843fd88b62f4da774fc49')throw Error('App ERP inventory overlap proof differs');
const overlapRows=immutable(JSON.parse(decodeMembershipAuditBytes(overlapRaw)) as typeof orderMembers);
const stockOverlap=overlapRows[0];
if(overlapRows.length!==1 || stockOverlap.index!==3382 || stockOverlap.chunkStart!==3360
 ||stockOverlap.file!==stockLedger[1].file || stockOverlap.chunkEntriesSha256!==stockLedger[1].chunkEntriesSha256
 ||stockOverlap.predecessorCommit!=='62b3804a5e0f20f21a5f11c22fb12a1b095700af' || stockOverlap.predecessorTree!=='0ab67a4ff6a0f47c4a066d79f0f0627ab71b5107'
 ||JSON.stringify(stockOverlap.current)!==JSON.stringify(stockOverlap.checkpoint)
 ||JSON.stringify(stockOverlap.predecessor)!==JSON.stringify(stockLedger[1].current))
 throw Error('App ERP inventory overlap scope differs');
const stockCommitRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-stock-commit-predecessor-20261220.json'));
if(sha(stockCommitRaw)!=='96e2c0a306a5a3c37998537faa57b867cf15f2fe55ec009954983d9f70001737')throw Error('App ERP stock completion proof differs');
const stockCommitRows=immutable(JSON.parse(decodeMembershipAuditBytes(stockCommitRaw)) as typeof orderMembers);
const stockCommit=stockCommitRows[0];
if(stockCommitRows.length!==1 || stockCommit.index!==3382 || stockCommit.chunkStart!==3360
 ||stockCommit.file!==stockOverlap.file || stockCommit.chunkEntriesSha256!==stockOverlap.chunkEntriesSha256
 ||stockCommit.predecessorCommit!=='df347eb8706ac15a35f142b50e8ad3b319a23b9a' || stockCommit.predecessorTree!=='57a9c71d881df78fe2d732896ffc0f67b88b3f9a'
 ||JSON.stringify(stockCommit.current)!==JSON.stringify(stockCommit.checkpoint)
 ||JSON.stringify(stockCommit.predecessor)!==JSON.stringify(stockOverlap.current))
 throw Error('App ERP stock completion scope differs');
const shopRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-inventory-shop-predecessor-20261220.json'));
if(sha(shopRaw)!=='099e3d2a1510e5c51b5ceadce22ceb8eebe95b4a8d99675dc2bb5daa53217319')
 throw Error('App ERP inventory shop proof differs');
const shopRows=immutable(JSON.parse(decodeMembershipAuditBytes(shopRaw)) as typeof orderMembers);
const inventoryShop=shopRows[0];
if(shopRows.length!==1 || inventoryShop.index!==3378 || inventoryShop.chunkStart!==3360
 ||inventoryShop.file!==erpReceipt.file ||inventoryShop.chunkEntriesSha256!==erpReceipt.chunkEntriesSha256
 ||inventoryShop.predecessorCommit!=='66773c224732a799c25ed16a83c95e5ee0d65f1e'
 ||inventoryShop.predecessorTree!=='ffb9a94a4b9af37c98ec2584f5edf605c9a51c77'
 ||JSON.stringify(inventoryShop.current)!==JSON.stringify(inventoryShop.checkpoint)
 ||JSON.stringify(inventoryShop.predecessor)!==JSON.stringify(erpReceipt.current))
 throw Error('App ERP inventory shop scope differs');
const warehouseRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-warehouse-predecessors-20261220.json'));
if(sha(warehouseRaw)!=='319f06238c3f498a5281ed4285d212703569a133bab1f481f91129a4af500ca3')
 throw Error('App ERP warehouse proof differs');
const warehouseRows=immutable(JSON.parse(decodeMembershipAuditBytes(warehouseRaw)) as typeof orderMembers);
const warehouseBefore=[inventoryShop,stockTime[0]];
if(warehouseRows.length!==2 || warehouseRows.some((row,i)=>row.index!==[3378,3381][i]
 || row.file!==warehouseBefore[i].file || row.chunkStart!==3360 || row.chunkEntriesSha256!==warehouseBefore[i].chunkEntriesSha256
 || row.predecessorCommit!=='4031c414dfc831500938218e0baded48d2b840bb'
 || row.predecessorTree!=='c18e8ae45da597e05b1511c05b5cdb6558cbba52'
 || JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)
 || JSON.stringify(row.predecessor)!==JSON.stringify(warehouseBefore[i].current)))
 throw Error('App ERP warehouse scope differs');
const attemptRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-attempt-limit-predecessor-20261220.json'));
if(sha(attemptRaw)!=='c93fe368b218b40c8443f5e8380e02f0535279a6d073b54a550f99915070c39a')
 throw Error('App ERP attempt proof differs');
const attemptRows=immutable(JSON.parse(decodeMembershipAuditBytes(attemptRaw)) as typeof orderMembers);
const attemptLimit=attemptRows[0];
if(attemptRows.length!==1 || attemptLimit.index!==3375 || attemptLimit.chunkStart!==3360
 ||attemptLimit.file!==erpReplay[0].file ||attemptLimit.chunkEntriesSha256!==erpReplay[0].chunkEntriesSha256
 ||attemptLimit.predecessorCommit!=='226cb4c9e467059b8b8e2ffce88b21718c2fd19c'
 ||attemptLimit.predecessorTree!=='918e185029a6aeb896ff0314441591cfe3ac14f0'
 ||JSON.stringify(attemptLimit.current)!==JSON.stringify(attemptLimit.checkpoint)
 ||JSON.stringify(attemptLimit.predecessor)!==JSON.stringify(erpReplay[0].current))
 throw Error('App ERP attempt scope differs');
const stockResultRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-stock-result-predecessor-20261220.json'));
if(sha(stockResultRaw)!=='6f9ac2f474e2af8d322a841e174f189b71b6d0bfd3bf074372bef84fe8b71963')throw Error('App ERP stock receipt proof differs');
const stockResultRows=immutable(JSON.parse(decodeMembershipAuditBytes(stockResultRaw)) as typeof orderMembers);
const stockResult=stockResultRows[0];
if(stockResultRows.length!==1 || stockResult.index!==3375 || stockResult.chunkStart!==3360
 ||stockResult.file!==attemptLimit.file || stockResult.chunkEntriesSha256!==attemptLimit.chunkEntriesSha256
 ||stockResult.predecessorCommit!=='fbb922c97e6f97aa99c9bd8685d1a80b459b45bb' || stockResult.predecessorTree!=='b2cac390399400652a087d983f091c61836bc941'
 ||JSON.stringify(stockResult.current)!==JSON.stringify(stockResult.checkpoint)
 ||JSON.stringify(stockResult.predecessor)!==JSON.stringify(attemptLimit.current))
 throw Error('App ERP stock receipt scope differs');
const orderMappingRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-order-mapping-predecessor-20261220.json'));
if(sha(orderMappingRaw)!=='b1798d3804bd250b3c551720c0b946e2c03f172c994bf77aa60a60d7262389d1')throw Error('App ERP unmapped order proof differs');
const orderMappingRows=immutable(JSON.parse(decodeMembershipAuditBytes(orderMappingRaw)) as typeof orderMembers);
const orderMapping=orderMappingRows[0];
if(orderMappingRows.length!==1 || orderMapping.index!==3375 || orderMapping.chunkStart!==3360
 ||orderMapping.file!==stockResult.file || orderMapping.chunkEntriesSha256!==stockResult.chunkEntriesSha256
 ||orderMapping.predecessorCommit!=='62eead57c04c5769dc58fa299f7df1073eadfae6' || orderMapping.predecessorTree!=='ca8596b9b3b7c3868542e332363e5e1ead919e2d'
 ||JSON.stringify(orderMapping.current)!==JSON.stringify(orderMapping.checkpoint)
 ||JSON.stringify(orderMapping.predecessor)!==JSON.stringify(stockResult.current))
 throw Error('App ERP unmapped order scope differs');
const grantSnapshotRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-grant-snapshot-predecessor-20261220.json'));
if(sha(grantSnapshotRaw)!=='6c4a8e6775ff597435ebe6f93925fa0ef9352c9bd9c9e0c0eadff3a0f05deb64')throw Error('App ERP authorization snapshot proof differs');
const grantSnapshotRows=immutable(JSON.parse(decodeMembershipAuditBytes(grantSnapshotRaw)) as typeof orderMembers);
const grantSnapshot=grantSnapshotRows[0];
if(grantSnapshotRows.length!==1 || grantSnapshot.index!==3375 || grantSnapshot.chunkStart!==3360
 ||grantSnapshot.file!==orderMapping.file || grantSnapshot.chunkEntriesSha256!==orderMapping.chunkEntriesSha256
 ||grantSnapshot.predecessorCommit!=='5524426bf95e2c76f549a298d5d63335252a8c0e' || grantSnapshot.predecessorTree!=='093d0e364b1a5ee0c4e18fc3371e8108ef862bdf'
 ||JSON.stringify(grantSnapshot.current)!==JSON.stringify(grantSnapshot.checkpoint)
 ||JSON.stringify(grantSnapshot.predecessor)!==JSON.stringify(orderMapping.current))
 throw Error('App ERP authorization snapshot scope differs');
const receiptLeaseRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-receipt-lease-predecessor-20261220.json'));
if(sha(receiptLeaseRaw)!=='d9bd64f12cad62ad7183a2ec8ebab3717c56c7df9dc1ec72d6f64cd46029c327')throw Error('App ERP receipt lease proof differs');
const receiptLeaseRows=immutable(JSON.parse(decodeMembershipAuditBytes(receiptLeaseRaw)) as typeof orderMembers);
const receiptLease=receiptLeaseRows[0];
if(receiptLeaseRows.length!==1 || receiptLease.index!==3375 || receiptLease.chunkStart!==3360
 ||receiptLease.file!==grantSnapshot.file || receiptLease.chunkEntriesSha256!==grantSnapshot.chunkEntriesSha256
 ||receiptLease.predecessorCommit!=='a44385f7dffeac1dd99931f5be364f3c84b3e917' || receiptLease.predecessorTree!=='b7389b6fd6402b85da0af7bd027ed805addb91d4'
 ||JSON.stringify(receiptLease.current)!==JSON.stringify(receiptLease.checkpoint)
 ||JSON.stringify(receiptLease.predecessor)!==JSON.stringify(grantSnapshot.current))
 throw Error('App ERP receipt lease scope differs');
const cancellationRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-cancellation-predecessors-20261220.json'));
if(sha(cancellationRaw)!=='727dc6692047e22c29fc283de0d7971aa87e78b927a948cff5a0cae41fe79e98')
 throw Error('App ERP cancellation proof differs');
const erpCancellation=immutable(JSON.parse(decodeMembershipAuditBytes(cancellationRaw)) as typeof orderMembers);
if(erpCancellation.length!==2 || erpCancellation.some((row,i)=>row.index!==[3378,3381][i]
 || row.file!==warehouseRows[i].file || row.chunkStart!==3360 || row.chunkEntriesSha256!==warehouseRows[i].chunkEntriesSha256
 || row.predecessorCommit!=='5c8577eb71fee844695e02d3070e4fd52820ad07'
 || row.predecessorTree!=='8c02431df82dcd2fe0e21e3877736244c1cba916'
 || JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)
 || JSON.stringify(row.predecessor)!==JSON.stringify(warehouseRows[i].current)))
 throw Error('App ERP cancellation scope differs');
const erpHttpRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-stock-ledger-and-methods-predecessors-20261220.json'));
if(sha(erpHttpRaw)!=='3de5fa22891a06380a116625d65e94859ab58b78d3434574d2efdc8549ee3bb4')throw Error('App ERP HTTP and stock ledger proof differs');
const erpHttp=immutable(JSON.parse(decodeMembershipAuditBytes(erpHttpRaw)) as typeof orderMembers);
if(erpHttp.length!==3 || erpHttp[0].index!==3008 || erpHttp[0].chunkStart!==3008
 ||erpHttp[0].file!=='workers-ts/src/routes/erpapi.ts' || erpHttp[0].predecessor.sha256!=='7797205ff460cc6f25b43d4d4cef58a639474414a62f84348d202156d15a7c69'
 ||erpHttp.some(row=>row.predecessorCommit!=='e867a6e449537126b52f1508cef849f4b26f6c58' || row.predecessorTree!=='8b9682455554e647cc8fb9e087a012a3d43aab71'
   ||JSON.stringify(row.current)!==JSON.stringify(row.checkpoint))
 ||[receiptLease,stockCommit].some((prior,i)=>{
   const row=erpHttp[i+1];
   return row.file!==prior.file || row.index!==prior.index || row.chunkStart!==prior.chunkStart
     ||row.chunkEntriesSha256!==prior.chunkEntriesSha256 || JSON.stringify(row.predecessor)!==JSON.stringify(prior.current);
 }))throw Error('App ERP HTTP and stock ledger scope differs');
const erpMembers=immutable([...erpHttp,receiptLease,...erpCancellation,stockLedger[0],stockCommit,...erpOriginal.filter(row=>row.index!==3378 && row.index!==3381)]);
const cancelRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-city-cancel-form-predecessor-20261220.json'));
if(sha(cancelRaw)!=='9e5a72adba763212454f33f79b16008bffbedcabb4970170221377bd7fc2a003')
 throw Error('App city cancellation proof differs');
const cancelSource=immutable(JSON.parse(decodeMembershipAuditBytes(cancelRaw)) as typeof orderMembers);
const cancellation=cancelSource[0];
if(cancelSource.length!==1 || cancellation.file!=='workers-ts/src/services/customer-work/CustomerCityDeliveryService.ts'
 ||cancellation.index!==3328 ||cancellation.chunkStart!==3328
 ||cancellation.predecessorCommit!=='c600fb7d1f7cd0e4a54937f274cfa9dfd36d9067'
 ||cancellation.predecessorTree!=='2441c9d3246b95a0c4dae41670d1bc9f2305316b'
 ||JSON.stringify(cancellation.current)!==JSON.stringify(cancellation.checkpoint))
 throw Error('App city cancellation scope differs');
// The remaining nine edits in this chunk were already present in D336.
// Each restores the exact original App member from the signed base tree.
const workRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-customer-work-neighbors-20261220.json'));
if(sha(workRaw)!=='ddaeb2a86766a9e8b934afe63b85597fd058b576f48072d8fc2e1953ccd447e2')
 throw Error('App customer work proof differs');
const workMembers=immutable(JSON.parse(decodeMembershipAuditBytes(workRaw)) as typeof orderMembers);
const workScope=[
 [3334,'CustomerWorkCashierService'],[3335,'CustomerWorkFinancialOperationRequest'],[3337,'CustomerWorkFinancialService'],
 [3339,'CustomerWorkFulfillmentRead'],[3341,'CustomerWorkOperationRequest'],[3343,'CustomerWorkOrdinaryCashierService'],
 [3348,'CustomerWorkScope'],[3356,'CustomerWorkWriteoffService'],[3357,'customerFulfillmentAuthority'],
] as const;
if(workMembers.length!==workScope.length || workMembers.some((row,i)=>
 row.index!==workScope[i][0] || row.chunkStart!==3328 || row.chunkEntriesSha256!==cancellation.chunkEntriesSha256
 ||row.file!=='workers-ts/src/services/customer-work/'+workScope[i][1]+'.ts'
 ||row.predecessorCommit!==productProof.predecessorCommit ||row.predecessorTree!==productProof.predecessorTree
 // FinancialService's accepted checkpoint is the d715da71 blob before the notification edits.
 ||JSON.stringify(row.index===3337 ? {
    bytes:25402,sha256:'9dc7247f73069956e9d1da395b412a21a31168ee5a60bd806fad0bc1059193ad',
    gitBlobSha1:'e026c60431492bfff4b30120ef3b313bc04df321',
   }:row.current)!==JSON.stringify(row.checkpoint)))throw Error('App customer work scope differs');
const cancelRows=immutable([...cancelSource,...workMembers]);
// Three product services changed before this continuation. Bind their individual
// source commits and reverse their edits without changing the signed App digest.
const shelfRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-shelf-neighbors-20261220.json'));
if(sha(shelfRaw)!=='a6f5694e6e3b70bdb53087006d8ed77724125061b65cbdc6822b754ab0b7f5aa')throw Error('App shelf neighbor proof differs');
const shelfMembers=immutable(JSON.parse(decodeMembershipAuditBytes(shelfRaw)) as typeof orderMembers);
const shelfScope=[
 [3564,'ProductDetailDesignData','6057681f3c26985de20262b5ffa5b1f7b601da43','9872ad030d69df59e3486d0893588639cf360875'],
 [3570,'ProductReplyMediaPolicy','657d2d07c110b959208976118d834a507b157829','25e3ec8b7d9a343ba1872539a5d64539aff3ec09'],
 [3575,'ProductSkuEditorService','44a5f91d098dff84b11edb458d07129a5eacbdb1','0b94e30dee3eb4e3e3419895a59f839b54e9e774'],
] as const;
if(shelfMembers.length!==shelfScope.length || shelfMembers.some((row,i)=>
 row.index!==shelfScope[i][0] || row.chunkStart!==3552 || row.chunkEntriesSha256!=='e843d1c6c1515d3cfae05903f66b4bed3781cc410b47476ac4710576a3e55409'
 ||row.file!=='workers-ts/src/services/product/'+shelfScope[i][1]+'.ts'
 ||row.predecessorCommit!==shelfScope[i][2] || row.predecessorTree!==shelfScope[i][3]
 ||JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)))throw Error('App shelf neighbor scope differs');
// The mini-share image at 5261 is the full reviewed after_source in the
// WeChat base archive at d715da71. The other four come directly from Git.
const timerTestRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-timer-test-neighbors-20261220.json'));
if(sha(timerTestRaw)!=='843f26edd07dfc447bd9f1965b44a8b7c4f3454598ac6cf9610a5b94d08998d6')throw Error('App timer test neighbor proof differs');
const timerTestMembers=immutable(JSON.parse(decodeMembershipAuditBytes(timerTestRaw)) as typeof orderMembers);
const timerTestScope=[
 [5249,'legacy-content-cache.test.ts','34394ce5e8de675c6fd6175683155bc37cf80712','b8c4e18fb73cb3720dffc02f56b5b22a1cc5f570'],
 [5261,'legacy-share-private-mini.test.ts','d715da71abf6ce6f3dba6f2ee1b57e143744ebe3','1d5591a680c513774299498902a6cf4422f84157'],
 [5267,'legacy-unpaid-order-gain-integral-native.test.ts','eb99c91eb3e7e73357ea7dc94552a3dbf17affb5','41969b992ba7b3a6de466d8df2cee35688c1c0e4'],
 [5271,'local-finance-unit-gate.test.ts','4f5ea6b003930bf84f8d23e132f3f180e6ecc7e5','bf4700094a89ac5f0b081865c92c5f09b11d81be'],
 [5273,'lottery-migration.test.ts','0cae32bda15d3bf4f68ca507fcb1174e6b58fa87','b137360486f2d176e35e869a37a907f4d488608f'],
] as const;
if(timerTestMembers.length!==timerTestScope.length || timerTestMembers.some((row,i)=>
 row.index!==timerTestScope[i][0] || row.chunkStart!==5248 || row.chunkEntriesSha256!=='59468c64f0294a23600f3ee4cc33049ba1117a67d956b4bed62c1533c18f3736'
 ||row.file!=='workers-ts/test/'+timerTestScope[i][1]
 ||row.predecessorCommit!==timerTestScope[i][2] || row.predecessorTree!==timerTestScope[i][3]
 ||JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)))throw Error('App timer test neighbor scope differs');
// The physical-product ERP code check in 04ed7883 changed this input parser
// before the continuation baseline. Restore only the exact preceding Git image.
const erpInputRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-product-input-predecessor-20261220.json'));
if(sha(erpInputRaw)!=='4cc66a22c76dbaf940263248092f152754f27260bc74d4d7d886683d7910d182')throw Error('App ERP product input proof differs');
const erpInputs=immutable(JSON.parse(decodeMembershipAuditBytes(erpInputRaw)) as typeof orderMembers);
if(erpInputs.length!==1 || erpInputs.some(row=>row.index!==3158 || row.chunkStart!==3136
 ||row.file!=='workers-ts/src/services/admin/AdminLegacyProductInput.ts'
 ||row.chunkEntriesSha256!=='87e384e56d7924ba94660eef597e5d4c1275a81e078ba7bb7389e8b7176951d4'
 ||row.predecessorCommit!=='4b100edc928eba1f7bc05c3a7dafbd8bf4cd66b1'
 ||row.predecessorTree!=='46a57ea3901ea3d8c1001d031aa3273d1c549513'
 ||JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)))throw Error('App ERP product input scope differs');
// These two adjacent files had changed before the migration continuation.
// Keep the exact signed App images separate from the live cashier readers.
const cashierRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-cashier-neighbors-20261220.json'));
if(sha(cashierRaw)!=='78f2798408247cf21bcede1b0257b8e2cbd5b7a46d5970cf6827aaada607d943')throw Error('App cashier neighbor proof differs');
const cashierMembers=immutable(JSON.parse(decodeMembershipAuditBytes(cashierRaw)) as typeof orderMembers);
const cashierScope=[
  [3176,'workers-ts/src/services/admin/AdminMobileOrderOperationService.ts','80bf76982769315c81cc97c4ec7159fb6cbf0054','b1248f5f448360d2d4a6b435f82ef3c764d28604'],
  [3199,'workers-ts/src/services/admin/AdminPcBaseService.ts','d715da71abf6ce6f3dba6f2ee1b57e143744ebe3','1d5591a680c513774299498902a6cf4422f84157'],
] as const;
if(cashierMembers.length!==cashierScope.length || cashierMembers.some((row,i)=>
 row.index!==cashierScope[i][0] || row.chunkStart!==3168 || row.chunkEntriesSha256!=='7e3181682abbe25c31be831af23b5d876be4ce5820684eb2672b0dd6c8f0fb91'
 || row.file!==cashierScope[i][1] || row.predecessorCommit!==cashierScope[i][2] || row.predecessorTree!==cashierScope[i][3]
 || JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)))throw Error('App cashier neighbor scope differs');
const operationsRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-legacy-operations-predecessors-20261211.json'));
if(sha(operationsRaw)!=='c1502e01c288d71e78bbe693be4e8d8997ccbea9408c56eca9732f05eafac105')throw Error('App legacy operations historical proof differs');
const operationsProof=immutable(JSON.parse(decodeMembershipAuditBytes(operationsRaw)) as {
 predecessorCommit:string;predecessorTree:string;members:OperationMember[];
});
if(operationsProof.predecessorCommit!=='ed9f12727f793abb7ced65de568c4eb1f739dde0'
 ||operationsProof.predecessorTree!=='730350879f2defda205f37cd765ea88b9aaa7a80'
 ||JSON.stringify(operationsProof.members.map(row=>row.index))!=='[45,150,283,331,385,407,414,424,431,445,467,475,480,485,493,508,534,536,537,540,548,551,552,800,970,972,986,1020,1022,1041,1043,1578,1819,1823,1824,1826,1838,1849,1855,1975,2188,2311,2317,2330,2345,2354,2363,2377,2378,2379,2384,2400,2401,2402,2408,2409,2411,2435,2454,2462,2465,2492,2497,2518,2521,2522,2552,3009,3012,3021,3099,3115,3119,3120,3122,3154,3163,3171,3174,3181,3182,3184,3190,3206,3208,3210,3220,3232,3234,3239,3242,3249,3250,3259,3261,3265,3267,3268,3270,3275,3281,3286,3309,3312,3323,3363,3367,3373,3379,3382,3383,3384,3392,3399,3458,3521,3523,3528,3552,3562,3565,3622,3635,3644,3647,3649,3652,3656,3674,3697,3700,3708,3710,3716,3744,3749,3751,3753,3762,3764,3767,3983,3990,4107,4151,4175,4181,4190,4204,4207,4213,4898,5268,5703,5706,5741,5742,5792]')
 throw Error('App legacy operations historical scope differs');
const erpJsonRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-json-predecessors-20261220.json'));
if(sha(erpJsonRaw)!=='cceb938771e00d99c9e757acd9a75a013fabd8810e17e4d08553f99938346bf2')throw Error('App ERP JSON proof differs');
const erpJson=immutable(JSON.parse(decodeMembershipAuditBytes(erpJsonRaw)) as typeof orderMembers);
const erpJsonPrior=[stockLedger[0],operationsProof.members.find(row=>row.index===3379)!];
if(erpJson.length!==2 || erpJson.some((row,i)=>{
 const prior=erpJsonPrior[i];
 return !prior || row.file!=='workers-ts/src/services/erp/'+['ErpInput','ErpProviderPolicy'][i]+'.ts'
   ||row.file!==prior.file || row.index!==prior.index || row.chunkStart!==3360 || row.chunkStart!==prior.chunkStart
   ||row.chunkEntriesSha256!==prior.chunkEntriesSha256 || row.predecessorCommit!=='dcaeebc96bbebd453a3dfb98abce47172d887c9b'
   ||row.predecessorTree!=='7fca5d49f984962125104efe6d06c13d65519972' || JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)
   ||JSON.stringify(row.predecessor)!==JSON.stringify(prior.current);
}))throw Error('App ERP JSON scope differs');
const cashierMenuRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-supplier-cashier-menu-predecessor-20261220.json'));
if(sha(cashierMenuRaw)!=='71ca69341106d836748f48bdfe17650aa5ff47f758bb9bf51927197010b6f411')throw Error('App supplier cashier menu proof differs');
const cashierMenuRows=immutable(JSON.parse(decodeMembershipAuditBytes(cashierMenuRaw)) as typeof orderMembers);
const cashierMenuPrior=operationsProof.members.find(row=>row.index===3656)!;
if(cashierMenuRows.length!==1 || cashierMenuRows.some(row=>
 !cashierMenuPrior || row.file!=='workers-ts/src/services/supplier/SupplierPermissionService.ts'
 ||row.file!==cashierMenuPrior.file || row.index!==3656 || row.chunkStart!==3648 || row.chunkStart!==cashierMenuPrior.chunkStart
 ||row.chunkEntriesSha256!==cashierMenuPrior.chunkEntriesSha256 || row.predecessorCommit!=='7e668ee74fa4d08a498fd7f9ca76b6c6ad99b410'
 ||row.predecessorTree!=='9ee78090bb93a6233cfdeff39f2c464312230b04' || JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)
 ||JSON.stringify(row.predecessor)!==JSON.stringify(cashierMenuPrior.current)
))throw Error('App supplier cashier menu scope differs');
const erpPricesRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-prices-predecessors-20261220.json'));
if(sha(erpPricesRaw)!=='0f2083881168a9bb174b64eabfe2c95ed093760c609dc32c1da437676f122402')throw Error('App ERP prices proof differs');
const erpPrices=immutable(JSON.parse(decodeMembershipAuditBytes(erpPricesRaw)) as typeof orderMembers);
const erpPricesPrior=erpJson;
if(erpPrices.length!==2 || erpPrices.some((row,i)=>{
 const prior=erpPricesPrior[i];
 return !prior || row.file!=='workers-ts/src/services/erp/'+['ErpInput','ErpProviderPolicy'][i]+'.ts'
   ||row.file!==prior.file || row.index!==prior.index || row.chunkStart!==3360 || row.chunkStart!==prior.chunkStart
   ||row.chunkEntriesSha256!==prior.chunkEntriesSha256 || row.predecessorCommit!=='075f0472c07afb56192e4ae450614641d63da592'
   ||row.predecessorTree!=='38dd42fae091594318dbd74235b61185d9049c7a' || JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)
   ||JSON.stringify(row.predecessor)!==JSON.stringify(prior.current);
}))throw Error('App ERP prices scope differs');
const erpFactPageRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-erp-fact-page-predecessor-20261220.json'));
if(sha(erpFactPageRaw)!=='eac026482c6c07a91ae6c331229953bc81776aa500f94988e1ab1afc31ed7297')throw Error('App ERP fact page proof differs');
const erpFactPage=immutable(JSON.parse(decodeMembershipAuditBytes(erpFactPageRaw)) as typeof orderMembers);
const erpFactPagePrior=erpCancellation;
if(erpFactPage.length!==1 || erpFactPage.some((row,i)=>{
 const prior=erpFactPagePrior[i];
 return !prior || row.file!=='workers-ts/src/services/erp/ErpProviderFacts.ts'
   ||row.file!==prior.file || row.index!==prior.index || row.chunkStart!==3360 || row.chunkStart!==prior.chunkStart
   ||row.chunkEntriesSha256!==prior.chunkEntriesSha256 || row.predecessorCommit!=='4a39479edd4c23303af3909573bf4964600fde0c'
   ||row.predecessorTree!=='9f3f66f7d68259f38886d8b6758a6a493b237c08' || JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)
   ||JSON.stringify(row.predecessor)!==JSON.stringify(prior.current);
}))throw Error('App ERP fact page scope differs');
const originRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-shop-origins-predecessors-20261220.json'));
if(sha(originRaw)!=='d4cd79dfc57a2c6916ba08e97c1bf22fa021554f5522e3dd4c621e8254902c72')throw Error('App storefront origin proof differs');
const originRows=immutable(JSON.parse(decodeMembershipAuditBytes(originRaw)) as typeof orderMembers);
if(originRows.length!==2 || originRows.some((row,i)=>
 row.index!==[4545,5991][i] || row.file!==['workers-ts/test/deployment-shop-origin.test.ts','workers-ts/wrangler.toml'][i]
 || row.predecessorCommit!=='a2b8265276ec35f57110deaa7d3f9598ed6f9969' || row.predecessorTree!=='c147fd72dc342c62f83c8be7536c2c2242b2a830'
 || JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)))throw Error('App storefront origin scope differs');
const mergeRaw=readFileSync(resolve(import.meta.dirname,'../fixtures/app-si-merge-predecessors-20261220.json'));
if(sha(mergeRaw)!=='d9b9a543682b016e27dbf00684a9042b0dde7142d5407b9940006373333a8f10')throw Error('App main merge proof differs');
const mergeRows=immutable(JSON.parse(decodeMembershipAuditBytes(mergeRaw)) as typeof orderMembers);
const mergePrior=(index:number)=>index===1022?operationsProof.members.find(row=>row.index===1022):
 index===3656?cashierMenuRows[0]:undefined;
if(JSON.stringify(mergeRows.map(row=>row.index))!=='[1022,1035,2268,3656,5535]' || mergeRows.some(row=>{
 const prior=mergePrior(row.index);
 return row.predecessorCommit!=='7502e303cec882e1e2f33f9e8b2e271a0a46ab71' || row.predecessorTree!=='8fcf46ee25b36f7863af1991f4a851b3f69e0156'
  || JSON.stringify(row.current)!==JSON.stringify(row.checkpoint)
  || ((row.index===1022 || row.index===3656) && (!prior || prior.file!==row.file || prior.index!==row.index
    || prior.chunkEntriesSha256!==row.chunkEntriesSha256 || JSON.stringify(row.predecessor)!==JSON.stringify(prior.current)));
}))throw Error('App main merge scope differs');
// Supplier routes share chunk 3008 with the migration runner. Only the five
// insertions for review sync 0185 (52de0780) separate it from d715da71.
const reviewMigration:ObservedByteEdits=immutable({
 file:'workers-ts/src/services/MigrationService.ts',index:3014,chunkStart:3008,
 chunkEntriesSha256:'0cbefbd0e1b28cc977b5a40765569199483e9f4cd0e4bd146fe9f0089bca26f8',
 current:{bytes:377609,sha256:'4500cf83290516f98d19b4969b8dc369230349b809ac217273a86034fee07d1f',
  gitBlobSha1:'81258b0cd78a67c55ee7f58a07f4e472fb7c6f14'},
 predecessor:{bytes:377119,sha256:'51901b6072d17bf3c5649d2d3ad96e11b215d1332fc33029c942c838a1613290',
  gitBlobSha1:'e33a8cb0d1e3f3db493fda33fbe7268b937678fe'},
 inverseEdits:[
  {offset:0,afterBytes:156,beforeUtf8:''},
  {offset:9698,afterBytes:85,beforeUtf8:''},
  {offset:25936,afterBytes:29,beforeUtf8:''},
  {offset:26035,afterBytes:147,beforeUtf8:''},
  {offset:377368,afterBytes:73,beforeUtf8:''},
 ],
});
const editedMember = (file:string,chunkStart:number) =>
 pickingDdlProof.members.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? combinationProof.members.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? originRows.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? mergeRows.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? erpFactPage.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? erpCancellation.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? cashierMenuRows.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? erpPrices.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? erpJson.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? erpHttp.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? stockCommitRows.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? overlapRows.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? stockLedger.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? stockTime.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? operationsProof.members.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? erpInputs.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? cashierMembers.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? timerTestMembers.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? shelfMembers.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? cancelRows.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? erpMembers.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? loginMembers.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? inventoryMembers.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? categoryMembers.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? neighbors.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? storeLoginNeighbors.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? supplierLoginNeighbors.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? serviceLoginNeighbors.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? orderMembers.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? outboxMembers.find(row=>row.file===file && row.chunkStart===chunkStart)
 ?? (file===reviewMigration.file && chunkStart===reviewMigration.chunkStart ? reviewMigration : undefined);

function projectObservedByteEdits(native:Uint8Array,row:OperationMember,label:string):Buffer{
 const predecessor=applyObservedInverse(native,row,label);
 if(mergeRows.some(item=>item===row)){
  const prior=mergePrior(row.index);
  return prior?projectObservedByteEdits(predecessor,prior,'main merge'):predecessor;
 }
 if(row===cashierMenuRows[0])return projectObservedByteEdits(predecessor,cashierMenuPrior,'Supplier cashier menus');
 const priceIndex=erpPrices.findIndex(item=>item===row);
 if(priceIndex!==-1)return projectObservedByteEdits(predecessor,erpPricesPrior[priceIndex],'ERP prices');
 const pageIndex=erpFactPage.findIndex(item=>item===row);
 if(pageIndex!==-1)return projectObservedByteEdits(predecessor,erpFactPagePrior[pageIndex],'ERP fact page');
 const jsonIndex=erpJson.findIndex(item=>item===row);
 if(jsonIndex!==-1)return projectObservedByteEdits(predecessor,erpJsonPrior[jsonIndex],'ERP JSON');
 if(row===erpHttp[1])return projectObservedByteEdits(predecessor,receiptLease,'ERP stock receipt evidence');
 if(row===erpHttp[2])return projectObservedByteEdits(predecessor,stockCommit,'ERP stock ledger');
 if(row===receiptLease)return projectObservedByteEdits(predecessor,grantSnapshot,'ERP receipt lease');
 if(row===grantSnapshot)return projectObservedByteEdits(predecessor,orderMapping,'ERP authorization snapshot');
 if(row===orderMapping)return projectObservedByteEdits(predecessor,stockResult,'ERP unmapped order');
 if(row===stockResult)return projectObservedByteEdits(predecessor,attemptLimit,'ERP stock receipt');
 if(row===attemptLimit)return applyObservedInverse(predecessor,erpReplay[0],'ERP attempts');
 const erpCancelIndex=erpCancellation.findIndex(r=>r===row);
 if(erpCancelIndex!==-1)return projectObservedByteEdits(predecessor,warehouseRows[erpCancelIndex],'ERP cancellation');
 const warehouseIndex=warehouseRows.findIndex(r=>r===row);
 if(warehouseIndex!==-1)return projectObservedByteEdits(predecessor,warehouseBefore[warehouseIndex],'ERP warehouse');
 if(row===stockCommit)return projectObservedByteEdits(predecessor,stockOverlap,'ERP inventory completion');
 if(row===stockOverlap)return projectObservedByteEdits(predecessor,stockLedger[1],'ERP inventory overlap');
 if(row===stockLedger[1])return projectObservedByteEdits(predecessor,stockTime[1],'ERP inventory time');
 if(row===stockTime[0])return applyObservedInverse(predecessor,erpOriginal[3],'ERP dispatcher');
 if(row===stockTime[1]){
  const stockReader=operationsProof.members.find(item=>item.index===3382 && item.file===row.file);
  if(!stockReader || JSON.stringify(row.predecessor)!==JSON.stringify(stockReader.current))
   throw Error('App ERP inventory reader scope differs');
  return applyObservedInverse(predecessor,stockReader,'ERP inventory reader');
 }
 if(row===inventoryShop)return projectObservedByteEdits(predecessor,erpReceipt,'ERP inventory shop');
 if(row===erpReceipt){
  const replay=applyObservedInverse(predecessor,erpReplay[1],'ERP receipt');
  return applyObservedInverse(replay,erpOriginal[2],'ERP provider facts');
 }
 const wechat=inventoryMembers.find(member=>member===row && [3758,3765].includes(member.index));
 if(wechat?.appOriginal)return applyObservedInverse(predecessor,{...row,...wechat.appOriginal},'WeChat base selection');
 const env=loginMembers.find(member=>member===row && member.index===2547);
 if(env?.appOriginal) return applyObservedInverse(predecessor,{...row,...env.appOriginal},'login environment');
 if(row.file===menuService.file&&row!==menuService){
  if(row.index!==menuService.index||row.chunkStart!==menuService.chunkStart||row.priorSelection)
   throw Error('App user center menu predecessor scope differs');
  return projectObservedByteEdits(predecessor,menuService,'user center menu');
 }
 if(row.index===480 && row.file==='view/admin-ts/src/pages/order/OrderDetail.vue' && operationsProof.members.includes(row)){
  if(row.priorSelection || !matches(predecessor,inventoryMembers[0].current))throw Error('App offline order page predecessor differs');
  return projectObservedByteEdits(predecessor,inventoryMembers[0],'inventory neighbor');
 }
 if(row.priorSelection){
  const selected = (row.file==='view/admin-ts/src/pages/Login.vue' && row.index===385)
    || (row.file==='workers-ts/src/services/supplier/SupplierOrderDistributionService.ts' && row.index===3647)
    || (row.file==='workers-ts/src/routes/supplierapi.ts' && row.index===3012)
    || (row.file==='workers-ts/src/services/supplier/SupplierPermissionService.ts' && row.index===3656)
    || (row.file==='workers-ts/src/controllers/supplier/SupplierController.ts' && row.index===2497)
    || (row.file==='workers-ts/src/controllers/supplier/SupplierProductVideoController.ts' && row.index===2518)
    ? '3bff515e1af0eedb73d796e2e9ab1fc85520cd5a'
    : (row.file==='workers-ts/src/services/content/DiyHomeCompatibilityService.ts' && row.index===3312)
      || (row.file==='workers-ts/src/services/supplier/SupplierFulfillmentService.ts' && row.index===3635)
      || (row.file==='workers-ts/src/controllers/api/v1/ProductController.ts' && row.index===2462)
      || (row.file==='view/supplier-ts/src/api/supplier.ts' && row.index===972)
      || (row.file==='workers-ts/scripts/admin-setting-frontend-parity-audit.ts' && row.index===2188)
      || (row.file==='view/supplier-ts/src/pages/Orders.vue' && row.index===1022)
      || (row.file==='view/supplier-ts/src/types.ts' && row.index===1043)
      || (row.file==='workers-ts/test/supplier-order-generations.test.ts' && row.index===5706)
      ? '86bef76eec5cf0c261097da72efcda22f1ff543b'
    : row.file==='workers-ts/src/services/supplier/SupplierOfflinePaymentService.ts' && row.index===3644
      ? '46db84bee0587b3d8bff8dabb969a7d3e06b27f2'
    : row.file==='workers-ts/src/services/wechat/WechatLiveService.ts' && row.index===3762
      ? '8eb81eefb60d818dbdbb7fddef76c58a25cbe53a'
    : row.file==='workers-ts/src/services/wechat/WechatMiniProgramCodeService.ts' && row.index===3764
      ? '6dc28867cab665bb6874520c36ea1c13cc653937'
    : row.file==='workers-ts/src/services/waybill/CrmebOnePassWaybillProvider.ts' && row.index===3749
      ? 'd715da71abf6ce6f3dba6f2ee1b57e143744ebe3'
    : row.file==='workers-ts/src/services/wechat/WechatQrcodeAdminService.ts' && row.index===3767
    ? '34394ce5e8de675c6fd6175683155bc37cf80712'
    : (row.file==='workers-ts/src/services/out/OutApiService.ts' && row.index===3523)
      || (row.file==='workers-ts/src/services/kefu/KefuRealtimeService.ts' && row.index===3392)
      || (row.file==='workers-ts/src/services/order/OrderNotificationAdminService.ts' && row.index===3458)
      || (row.file==='workers-ts/src/services/admin/AdminRefundOperationService.ts' && row.index===3242)
      || (row.file==='view/admin-ts/src/pages/user/UserList.vue' && row.index===551)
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
const operationLogs='view/admin-ts/src/pages/system/LogList.vue';
const sourceChunks = [
 {start:448,digest:'9f247a3b56db2661b0ab7c17220a349e0e6ca9b581a5723349988b32baee983f',
  members:[{index:457,file:'view/admin-ts/src/pages/marketing/IntegralLog.vue'},{index:471,file:'view/admin-ts/src/pages/operations/LegacyRuntimeHistory.vue'}]},
 {start:480,digest:'fb3bd02d1e5df8d40befa17d8fcbd26dd9911c1bc79f6d6874f3580f3a5088f6',
  members:[{index:500,file:'view/admin-ts/src/pages/setting/CityDeliveryRecords.vue'}]},
 {start:3104,digest:'a6f4c716ee94d776ed6e771b5ae98d4e9b94a20b97e35b6679b784106b01f746',
  members:[{index:3105,file:'workers-ts/src/services/admin/AdminCityDeliveryRecordService.ts'}]},
 {start:224,digest:'05e38f9775928b34635a3584175b1489a6555dcf4679be5449661fa7bb447498',
  members:[{index:230,file:routeApi}]},
 {start:416,digest:'9e38bac80f4787e0e5c4ff60d51f158ffde5fd712bf3f82f439b8b1fd6fede1b',
  members:[{index:436,file:rechargeOrders},{index:440,file:'view/admin-ts/src/pages/kefu/KefuList.vue'}]},
 {start:512,digest:'d7555095f9b82f74d115a8e3ff36dd3e91bc949fa9093842f97ced59c35b722e',
  members:[{index:543,file:operationLogs}]},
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
 if(file==='view/admin-ts/src/pages/marketing/IntegralLog.vue' || file==='view/admin-ts/src/pages/kefu/KefuList.vue' || file===operationLogs || file==='view/admin-ts/src/pages/operations/LegacyRuntimeHistory.vue' || file==='view/admin-ts/src/pages/setting/CityDeliveryRecords.vue' || file==='workers-ts/src/services/admin/AdminCityDeliveryRecordService.ts')return Buffer.from(projectAdminLegacyOperationsPredecessor(file,decodeMembershipAuditBytes(checkpoint)));
 if(file===rechargeOrders){
  const row=membershipLiveAuditProof.sourceChanges.find(item=>item.file===file);
  if(!row?.dated)throw Error('App recharge orders historical source absent');
  const d336=projectAdminLegacyOperationsPredecessor(file,decodeMembershipAuditBytes(checkpoint));
  return reverseMembershipAuditInput(Buffer.from(d336),row,row.dated);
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
 // The Pages checkpoint still reads physical bytes. The route index
 // checkpoint already restores the original SMS callback predecessor.
 const pages=file==='view/admin-ts/functions/adminapi/[[path]].ts' && chunkStart===32;
 if(pages || (file==='workers-ts/src/routes/index.ts' && chunkStart===3008)){
  if(pages && !Buffer.from(native).equals(Buffer.from(checkpoint)))throw Error('App legacy operations native and checkpoint images differ');
  try { native=Buffer.from(projectReadAssemblyPredecessor(file,decodeMembershipAuditBytes(native))); }
  catch { throw Error('App legacy operations complete current source differs'); }
  if(pages)checkpoint=native;
 }
 if(file==='view/admin-ts/src/pages/order/OrderDetail.vue' && chunkStart===480){
  if(!Buffer.from(native).equals(Buffer.from(checkpoint)))throw Error('App legacy operations native and checkpoint images differ');
  try {
   const current=decodeMembershipAuditBytes(native);
   // Validate the full current image, including both new lines, before
   // reversing just the cancellation panel for the earlier offline proof.
   projectAdminLegacyOperationsPredecessor(file,current);
   const lines=current.split('\n');
   lines.splice(161,1);
   lines.splice(15,1);
   native=Buffer.from(lines.join('\n'));
   if(sha(native)!=='5f5111014a37e9c2c0e7f908ee260eb7e3fec8d000e9334e8e38aabefc8dd15b')
    throw Error('Shipment cancellation inverse differs');
   checkpoint=native;
  } catch { throw Error('App legacy operations complete current source differs'); }
 }
 if(file==='view/admin-ts/src/pages/system/AttachmentLibrary.vue' && chunkStart===512){
  if(!Buffer.from(native).equals(Buffer.from(checkpoint)))throw Error('App legacy operations native and checkpoint images differ');
  // The signed App member predates just the profile editor, while the admin
  // inverse covers earlier storage changes too. Verify both whole images.
  const row=operationsProof.members.find(member=>member.file===file && member.index===537);
  try {
   const current=decodeMembershipAuditBytes(native);
   if(!row || !matches(Buffer.from(projectAdminLegacyOperationsPredecessor(file,current)),row.predecessor))
    throw Error('Attachment predecessor differs');
   const lines=current.split('\n');
   lines.splice(75,1);
   lines.splice(50,1);
   if(sha(Buffer.from(lines.join('\n')))!=='170b23916c84e5d78d6e946a5e910cfc7c0cde5cb6bf742850f60d5c64112552')
    throw Error('Attachment download inverse differs');
   lines.splice(74,1);
   lines.splice(11,2);
   if(sha(Buffer.from(lines.join('\n')))!=='2341e5f5e4c665595cf6af024744eb91283f4fdc388f72680e7f390b58199073')
    throw Error('Attachment inventory inverse differs');
   lines.splice(71,1);
   lines.splice(9,2);
   if(sha(Buffer.from(lines.join('\n')))!=='5c0d675e1cf37972f467599d54a9a650562df6c748a193fd1be55d520968184d')
    throw Error('Attachment direct storage inverse differs');
   lines.splice(71,1);
   lines.splice(11,1);
   if(sha(Buffer.from(lines.join('\n')))!=='87b4adb2e9ed748909a121d85bf83b0e1e8985d9bc19188829ea36f106e36d6b')
    throw Error('Attachment domain editor inverse differs');
   lines.splice(69,1);
   lines.splice(10,1);
   native=Buffer.from(lines.join('\n'));
   if(!matches(native,row.current))throw Error('Attachment profile inverse differs');
   checkpoint=native;
  } catch { throw Error('App legacy operations complete current source differs'); }
 }
 if(file==='workers-ts/src/services/user/UserFinanceService.ts' && chunkStart===3712){
  try { native=Buffer.from(projectAdminLegacyOperationsPredecessor(file,decodeMembershipAuditBytes(native))); }
  catch { throw Error('App inventory neighbor complete current source differs'); }
 }
 if(file==='view/admin-ts/src/pages/operations/EnterpriseWechat.vue' && chunkStart===448){
  if(!Buffer.from(native).equals(Buffer.from(checkpoint)))throw Error('App inventory neighbor native and checkpoint images differ');
  native=Buffer.from(projectAdminLegacyOperationsPredecessor(file,decodeMembershipAuditBytes(native)));
  checkpoint=native;
 }
 const reviewedCityTimestamp=cityTimestampMember(file,chunkStart);
 const edited=editedMember(file,chunkStart);
 const cityManifest=cityManifestMember(file,chunkStart);
 const config=isRunnerConfig(file,chunkStart)?runnerConfig:undefined;
 const source=sourceMember(file,chunkStart);
 const reviewed=edited??cityManifest??reviewedCityTimestamp??config??source;
 if(reviewed){
  const label=source?'historical input':config?'runner config':edited===menuService?'user center menu':
    edited===reviewMigration?'review migration':
    edited && originRows.some(row=>row===edited)?'storefront origins':
    edited && mergeRows.some(row=>row===edited)?'main merge':
    edited && cashierMenuRows.some(row=>row===edited)?'Supplier cashier menus':
    edited && erpPrices.some(row=>row===edited)?'ERP prices':
    edited && erpFactPage.some(row=>row===edited)?'ERP fact page':
    edited && erpJson.some(row=>row===edited)?'ERP JSON':
    edited && erpInputs.some(row=>row===edited)?'ERP product input':
    edited && cashierMembers.some(row=>row===edited)?'cashier neighbor':
    edited && timerTestMembers.some(row=>row===edited)?'timer test neighbor':
    edited && shelfMembers.some(row=>row===edited)?'shelf neighbor':
    edited && cancelRows.some(row=>row===edited)?'city cancellation and customer work':
    edited && erpMembers.some(row=>row===edited)?'ERP neighbor':
    edited && loginMembers.some(row=>row===edited)?'login neighbor':
    edited && inventoryMembers.some(row=>row===edited)?'inventory neighbor':
    edited && categoryMembers.some(row=>row===edited)?'category neighbor':
    edited && neighbors.some(row=>row===edited)?'chunk 3520':
    edited && storeLoginNeighbors.some(row=>row===edited)?'store login neighbor':
    edited && supplierLoginNeighbors.some(row=>row===edited)?'supplier login neighbor':
    edited && serviceLoginNeighbors.some(row=>row===edited)?'service login neighbor':
    edited && orderMembers.some(row=>row===edited)?'chunk 3456':
    edited && operationsProof.members.includes(edited)?'legacy operations':
    edited && combinationProof.members.includes(edited)?'combination':edited?'picking and DDL':cityManifest?'city manifest':'city timestamp';
  if(config && !matches(native,config.native))throw Error('App runner config complete native image differs');
  // The controllers, realtime presence and user directory readers restored the accepted
  // image. The operation layer independently checks every native byte below.
  const editor = operationsProof.members.find(row=>row===edited && (
    (row.index===385 && row.file==='view/admin-ts/src/pages/Login.vue')
    || (row.index===2518 && row.file==='workers-ts/src/controllers/supplier/SupplierProductVideoController.ts')
    || (row.index===551 && row.file==='view/admin-ts/src/pages/user/UserList.vue')
    || (row.index===3286 && row.file==='workers-ts/src/services/admin/AdminUserListService.ts')
    || (row.index===3749 && row.file==='workers-ts/src/services/waybill/CrmebOnePassWaybillProvider.ts')
    || (row.index===3312 && row.file==='workers-ts/src/services/content/DiyHomeCompatibilityService.ts')
    || (row.index===5706 && row.file==='workers-ts/test/supplier-order-generations.test.ts')
    || (row.index===3392 && row.file==='workers-ts/src/services/kefu/KefuRealtimeService.ts')
    || (row.index===2378 && row.file==='workers-ts/src/controllers/api/v1/AdminProductCategoryStyleController.ts')
    || (row.index===2379 && row.file==='workers-ts/src/controllers/api/v1/AdminProductDetailDesignController.ts')
    || (row.index===2462 && row.file==='workers-ts/src/controllers/api/v1/ProductController.ts')
  ));
  if(editor && !matches(native,editor.current))throw Error('App '+label+' complete current source differs');
  // These checkpoints predate quick edits, staff protection and image import hooks.
  // Each matches its signed App image with no older selection.
  const direct = operationsProof.members.find(row=>row===edited && (
    (row.index===3009 && row.file==='workers-ts/src/routes/index.ts') ||
    (row.index===552 && row.file==='view/admin-ts/src/stores/auth.ts') ||
    (row.index===283 && row.file==='view/admin-ts/src/api/productVideoUpload.ts') ||
    (row.index===331 && row.file==='view/admin-ts/src/components/ProductVideoUploader.vue') ||
    (row.index===3710 && row.file==='workers-ts/src/services/system/AttachmentService.ts') ||
    (row.index===150 && row.file==='view/admin-ts/scripts/helpers/express-page-runtime.cjs') ||
    (row.index===431 && row.file==='view/admin-ts/src/pages/express/ExpressList.vue') ||
    (row.index===3751 && row.file==='workers-ts/src/services/waybill/OrderWaybillJobService.ts') ||
    (row.index===475 && row.file==='view/admin-ts/src/pages/operations/StoreCatalogAuthor.vue') ||
    (row.index===3261 && row.file==='workers-ts/src/services/admin/AdminStaffAuthorService.ts') ||
    (row.index===3174 && row.file==='workers-ts/src/services/admin/AdminLevelAuthorService.ts')
    || (row.index===3983 && row.file==='workers-ts/test/admin-level-author.test.ts')
  ));
  if(direct && !matches(native,direct.current))throw Error('App '+label+' complete current source differs');
  // Supplier's D309 checkpoint removes the Hono environment type edit.
  // It predates the invoice routes but differs from the App selection at 3bff515e.
  const supplier = operationsProof.members.find(row=>row===edited && row.index===3012 && row.file==='workers-ts/src/routes/supplierapi.ts');
  const live = operationsProof.members.find(row=>row===edited && row.index===3762 &&
    row.file==='workers-ts/src/services/wechat/WechatLiveService.ts');
  if(live && !matches(native,live.current))throw Error('App '+label+' complete current source differs');
  const payment = operationsProof.members.find(row=>row===edited && row.index===3644 &&
    row.file==='workers-ts/src/services/supplier/SupplierOfflinePaymentService.ts');
  if(payment && !matches(native,payment.current))throw Error('App offline payment service differs: complete current source differs');
  const controller = operationsProof.members.find(row=>row===edited && row.index===2497 &&
    row.file==='workers-ts/src/controllers/supplier/SupplierController.ts');
  if(controller && !matches(native,controller.current))throw Error('App '+label+' complete current source differs');
  if(supplier && !matches(native,supplier.current))throw Error('App '+label+' complete current source differs');
  // The checkpoint reader independently restores later recharge and queue
  // revisions. Pin that exact blob as well as the live and original images.
  const order=originRows.find(row=>row===edited)??mergeRows.find(row=>row===edited)??erpFactPage.find(row=>row===edited)??erpPrices.find(row=>row===edited)??cashierMenuRows.find(row=>row===edited)??erpJson.find(row=>row===edited)??cashierMembers.find(row=>row===edited)??erpInputs.find(row=>row===edited)??timerTestMembers.find(row=>row===edited)??shelfMembers.find(row=>row===edited)??storeLoginNeighbors.find(row=>row===edited)??supplierLoginNeighbors.find(row=>row===edited)??serviceLoginNeighbors.find(row=>row===edited)??orderMembers.find(row=>row===edited)??inventoryMembers.find(row=>row===edited)??loginMembers.find(row=>row===edited)??erpMembers.find(row=>row===edited)??cancelRows.find(row=>row===edited);
  if(order && !matches(native,order.current))throw Error('App '+label+' complete current source differs');
  if(!config && (order ? !matches(checkpoint,order.checkpoint) : supplier
    ? !matches(checkpoint,{bytes:27221,sha256:'a4c8b281507572139752a61223b5f5c907e8801463896181a73dac8daff16944',gitBlobSha1:'1eb6bd136a1930f215f44b514821b52a36898457'})
    : live ? !matches(checkpoint,{bytes:45800,sha256:'89fc66b9e22d2c530f81a5121ff172e52c32df0205bf411960624c89c0512ce5',gitBlobSha1:'6ff2d2853865f455f949e2caa913aa0626467cc1'})
    : payment ? !matches(checkpoint,{bytes:20471,sha256:'f7cd1058d2716b55d0f555311f83ccc48cc201d70de48fd16ca65362983228e9',gitBlobSha1:'95d1182c40760780f8229dfd65fa85da3a4a5ce5'})
    : controller ? !matches(checkpoint,{bytes:34126,sha256:'51db4cc8687d1ea9df2a5ce4e0fac498a76b817f402afed465370884bd81d117',gitBlobSha1:'2eb9f848b0602aa3ad2acba32aa5ab021fdf494e'})
    : direct ? !!direct.priorSelection || !matches(checkpoint,direct.predecessor)
    : editor ? !editor.priorSelection || !matches(checkpoint,editor.priorSelection.predecessor)
    : !Buffer.from(native).equals(Buffer.from(checkpoint))))
   throw Error('App '+label+' native and checkpoint images differ');
  const predecessor=config?reverseAdminStoreCheckpointSource(file,decodeMembershipAuditBytes(checkpoint)):
    source?reviewedSourceImage(file,checkpoint):
    edited?projectObservedByteEdits(native,edited,label):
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
