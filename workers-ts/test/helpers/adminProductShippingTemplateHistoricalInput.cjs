'use strict';

const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { TextDecoder } = require('node:util');

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const blob = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const decode = (bytes) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-product-shipping-template-predecessor-20261211.json'));
if (sha(raw) !== 'd2572b8d3fead1f2bfd686e044415e25776ad61852cce1de7947383c332be72b') {
  throw Error('Freight template historical proof differs');
}
const proof = JSON.parse(decode(raw));
const paths = [
  'workers-ts/src/routes/adminapi.ts',
  'workers-ts/test/admin-cms-user-read-admin-audit.test.ts',
  'workers-ts/test/admin-staff-source-binding.test.ts',
  'workers-ts/test/admin-store-source-binding.test.ts',
  'workers-ts/test/message-center-source-binding.test.ts',
  'workers-ts/test/reviewed-route-tail-source-binding.test.ts',
];
if (proof.schema !== 'admin-product-shipping-template-predecessor/v1'
  || proof.predecessorCommit !== 'be40d20224635b7619c838cf4a09542664482cad'
  || proof.predecessorTree !== 'a1e8170515c39f2a9fd4324b84b7fbf4fa88112d'
  || JSON.stringify(proof.sources.map(row => row.file)) !== JSON.stringify(paths)
  || proof.sources[0].inverseEdits.length !== 2) {
  throw Error('Freight template historical proof scope differs');
}

function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 && blob(bytes) === image.gitBlobSha1;
}

function base64(value) {
  if (typeof value !== 'string') throw Error('Freight template exact source inverse differs');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value) throw Error('Freight template exact source inverse differs');
  return bytes;
}

// All route additions use complete current/predecessor images, with one
// fixed order. No previously accepted source is a fallback for the live one.
const promoterRaw = readFileSync(resolve(__dirname, '../fixtures/admin-promoter-list-predecessor-20261211.json'));
if (sha(promoterRaw) !== '88ac28e37b5edce03c9ec771f819f11ea2f5f9f92e6e2ca677dfee42b7f96a5e') {
  throw Error('Promoter list historical proof differs');
}
const promoter = JSON.parse(decode(promoterRaw));
if (promoter.schema !== 'admin-promoter-list-predecessor/v1'
  || promoter.predecessorCommit !== '22710592a9e30804dc206c5209f278b99a8e3ac3'
  || promoter.predecessorTree !== '92db6763c6c5b321ffc53bf0160a713b3c23f566'
  || JSON.stringify(promoter.sources.map(row => row.file)) !== JSON.stringify([
    'workers-ts/src/routes/adminapi.ts', 'workers-ts/src/services/admin/AdminPermissionService.ts',
  ]) || promoter.report.predecessor.sha256 !== proof.report.current.sha256) {
  throw Error('Promoter list historical proof scope differs');
}

const combinationRaw = readFileSync(resolve(__dirname, '../fixtures/admin-combination-statistics-predecessor-20261211.json'));
if (sha(combinationRaw) !== '0632cc0cffb2c336c91b92bfdca00b499c810e3feadce0025bc2e20626504226') {
  throw Error('Combination statistics historical proof differs');
}
const combination = JSON.parse(decode(combinationRaw));
if (combination.schema !== 'admin-combination-statistics-predecessor/v1'
  || combination.predecessorCommit !== '6a50731c9d20e2a01f076959745cd0887dceadd0'
  || combination.predecessorTree !== '0045685326419e5cf912dd375f99669447eb69c5'
  || combination.sources.length !== 1 || combination.sources[0].file !== 'workers-ts/src/routes/adminapi.ts'
  || combination.sources[0].inverseEdits.length !== 1 || combination.report.addedRoutes.routes.length !== 6
  || combination.sources[0].predecessor.sha256 !== promoter.sources[0].current.sha256
  || combination.report.predecessor.sha256 !== promoter.report.current.sha256) {
  throw Error('Combination statistics historical proof scope differs');
}

// The operations batch has multiple separated insertions. Only the exact live
// route and permission images can be projected into the prior proof chain.
const operationsRaw = readFileSync(resolve(__dirname, '../fixtures/admin-legacy-operations-predecessor-20261211.json'));
if (sha(operationsRaw) !== 'd08adf1ca595667e726d70f061a883d3f1fad43ea378d082044103f2fe8fe083') {
  throw Error('Admin legacy operations historical proof differs');
}
const operations = JSON.parse(decode(operationsRaw));
if (operations.schema !== 'admin-legacy-operations-predecessor/v1'
  || operations.predecessorCommit !== 'ed9f12727f793abb7ced65de568c4eb1f739dde0'
  || operations.predecessorTree !== '730350879f2defda205f37cd765ea88b9aaa7a80'
  || JSON.stringify(operations.sources.map(row => row.file)) !== JSON.stringify([...promoter.sources.map(row => row.file),
    'workers-ts/src/services/user/UserWithdrawalService.ts',
    'workers-ts/src/controllers/api/v1/AdminProductCategoryStyleController.ts',
    'workers-ts/src/controllers/api/v1/AdminProductDetailDesignController.ts',
    'workers-ts/test/admin-purchased-label-alias.test.ts',
    'workers-ts/src/services/admin/AdminUserListService.ts',
    'workers-ts/test/helpers/migrationMergeSourceBinding.ts',
    'workers-ts/src/controllers/api/v1/AdminWechatBasicsController.ts',
    'workers-ts/src/services/kefu/KefuRealtimeService.ts',
    'workers-ts/test/helpers/currentProviderTransportSourceContinuity.ts',
    'workers-ts/test/admin-wechat-app-author-source-binding.test.ts',
    'workers-ts/src/services/admin/AdminLevelAuthorService.ts',
    'workers-ts/test/admin-level-author.test.ts',
    'workers-ts/src/services/admin/AdminStaffAuthorService.ts',
    'view/admin-ts/src/pages/product/VirtualInventory.vue',
    'view/admin-ts/src/api/productVideoUpload.ts', 'view/admin-ts/src/components/ProductVideoUploader.vue',
    'view/admin-ts/src/pages/system/SystemList.vue', 'view/admin-ts/src/pages/config/CommerceSettings.vue',
    'workers-ts/src/controllers/api/v1/ProductController.ts',
    'workers-ts/test/supplier-product-label-runtime-source-binding.test.ts', 'view/admin-ts/src/pages/Login.vue',
    'view/admin-ts/src/stores/auth.ts', 'view/admin-ts/src/pages/setting/NotificationList.vue',
    'view/admin-ts/src/pages/content/WechatContent.vue', 'view/admin-ts/src/api/rechargeRefund.ts',
    'view/admin-ts/src/pages/finance/RechargeOrders.vue', 'view/admin-ts/src/pages/finance/RechargeRefundDialog.vue',
    'view/admin-ts/src/pages/user/PaidMembership.vue', 'workers-ts/src/services/user/AdminPaidMembershipService.ts',
    'workers-ts/src/controllers/api/v1/PublicController.ts', 'view/admin-ts/src/pages/system/AttachmentLibrary.vue',
    'view/admin-ts/src/pages/marketing/WechatLiveCatalog.vue',
    'workers-ts/src/controllers/api/v1/AdminWithdrawalDirectoryController.ts',paths[5],
    'view/admin-ts/src/pages/order/OrderDetail.vue','workers-ts/src/services/supplier/SupplierOfflinePaymentService.ts',
    'view/admin-ts/src/pages/system/ExternalApi.vue','view/admin-ts/src/pages/product/ProductList.vue',
    'view/admin-ts/src/pages/user/UserList.vue','view/admin-ts/src/pages/operations/EnterpriseWechat.vue',
    'workers-ts/src/services/user/UserFinanceService.ts','view/admin-ts/src/pages/system/LogList.vue',
    'view/admin-ts/src/pages/setting/CityDeliveryRecords.vue','workers-ts/src/services/admin/AdminCityDeliveryRecordService.ts',
    'view/admin-ts/src/pages/operations/LegacyRuntimeHistory.vue','view/admin-ts/src/pages/kefu/KefuList.vue',
    'view/admin-ts/src/pages/marketing/IntegralLog.vue','view/admin-ts/src/pages/supplier/SupplierDirectory.vue',
    'view/admin-ts/src/pages/express/ExpressList.vue',
    'view/admin-ts/src/pages/operations/StoreCatalogAuthor.vue',
    'view/admin-ts/scripts/helpers/store-author-runtime.cjs',
    'view/admin-ts/src/pages/agent/AgentList.vue',
    'view/admin-ts/scripts/helpers/express-page-runtime.cjs',
    'workers-ts/src/services/waybill/OrderWaybillJobService.ts'])
  || operations.sources[55].predecessor.sha256 !== 'fc3c50e67c795bcfdff91c09cacbb7d9fdc467083c1040c7fb13aa87ca9d8260'
  || operations.sources[54].predecessor.sha256 !== '779cd867634c3c06c19f84fd7600f7b5efd6ef9ab4058e152a990287bf845aed'
  || operations.sources[52].predecessor.sha256 !== '2be4a5af8b890c29e69a415bd1f8fbaf7f5ed4a6177a506d2bec044e2d540abf'
  || operations.sources[51].predecessor.sha256 !== 'f9469e72ff20fda84f0408f84dbbcd1791300a0ad8eed031faef7ba5f7b4e946'
  || operations.sources[50].predecessor.sha256 !== '793f7ea9743d53fb2bb1d5e9e8fa6cea4b3cde78aad53ad1bf6789da361ccfd5'
  || operations.sources[49].predecessor.sha256 !== 'f2b5f37a7464ac0e9ebd784186a3ce14bf652b452d18304508e4213fde2b3431'
  || operations.sources[48].predecessor.sha256 !== '287b8b9b716c046e8ecc981499d030af67fc39a25c162a88617e0337fde76950'
  || operations.sources[47].predecessor.sha256 !== '5aa680ba07286275a8b662a7fe426fad9f2833f46ea5b3f8f8201674c7adccea'
  || operations.reminderProvider.file !== 'workers-ts/src/services/work/EnterpriseWechatProviderClient.ts'
  || operations.reminderProvider.predecessor.sha256 !== '7ab6ba753b0a97c76056d556a7fdd15882442f23d07748c65502cd358c8e70dd'
  || operations.sources[44].predecessor.sha256 !== 'a668bbfe75e2c497bb2e9f5397c8c7b518214daf9342b99cbf75c9f704910dc5'
  || operations.sources[45].predecessor.sha256 !== '95e7ba00063fa0053e7c0c0eda3cf3a192ebef27c9b387c17cb0f26b644d1dc8'
  || operations.sources[46].predecessor.sha256 !== 'eb39c21a9b0f29927a9a7a9ce81839a11d608fd34819f1160a6b4e11d7dddb75'
  || operations.sources[43].predecessor.sha256 !== '20b2cce1e3cad17b7e9a70727e91ecf857854fd7643cedda29c6bbd78427c3dd'
  || operations.sources[42].predecessor.sha256 !== 'b0c589e166f337faf61971b4e72f52e0956a17e6e45fa7248bb1a6c302afa30f'
  || operations.sources[41].predecessor.sha256 !== 'c2764c476f5a8d7fdb34e21a47edf1056e12b827d35e66271e0ad104b2e5fad2'
  || operations.sources[40].predecessor.sha256 !== '5a03db8aa47bfebc9a210330d41c4d108788accbb98a681ece55b8afecb54974'
  || operations.sources[39].predecessor.sha256 !== '81fc3a5f4ef0e497f5303b5c5816edd6158ae6b571f1670f9c5b83d88baab776'
  || operations.sources[38].predecessor.sha256 !== '512c97f46b0ef63c0ce4c4a545b19689dc66f40a652bac8a0206a016b386e3c8'
  || operations.sources[37].predecessor.sha256 !== '8a05057e9f2b9ceea427fc4b0498c49ef272369c57940eba0aa402f22ddb8b25'
  || operations.sources[36].predecessor.sha256 !== '025898377ebe141648a0852f0bacb5711c3cf5a8adc3e5653cd7a48ddc7d1348'
  || operations.sources[35].current.sha256 !== '6b3f21a207dc834c46765941227c03fae1267d98f2109fc7fecc350f78bdd2f2'
  || JSON.stringify(operations.sources[35].predecessor) !== JSON.stringify(proof.sources[5].current)
  || operations.sources[34].current.sha256 !== '5a11afea7c516b5217758f82d471589ed3a27ab2dba01710524940ce1954defc'
  || operations.sources[34].predecessor.sha256 !== '303a18924f8f79f71d27a2e9310dcca3c08e97da0f4aad083355ba94524d3389'
  || operations.sources[34].inverseEdits.length !== 2 || operations.sources[34].inverseEdits.some(edit => edit.beforeBase64 !== '')
  || operations.sources[33].predecessor.sha256 !== 'a5fdb80796e76709a917f32b2df41551fcd2e939edf71bd0958711dfa6c1628b'
  || operations.sources[32].predecessor.sha256 !== 'ac8f705958d37423dda99d0b3d85a69819c502c2c674fb27993caa091de5a04e'
  || operations.sources[31].predecessor.sha256 !== '18e99dc0abe75256e46aa9b14c436259bf25906a84833c84a9058b6c7f1b1a3f'
  || operations.sources[29].predecessor.sha256 !== 'd97af2b4b317e26b2232e985f9b70a27521ef3e65173243183270db0c7102a34'
  || operations.sources[30].predecessor.sha256 !== '78b3905c22a41763db989bcaa08e6a04a903360ebedd95c6ee5d83c6243f9d0d'
  || operations.sources[28].predecessor.sha256 !== '855cb34d1ecb9e1b57920f42e28ca4df26b48ec603e1aa09df0f85219efce6e5'
  || operations.sources[27].predecessor.sha256 !== 'da8ce58a45682ee187e3906ac79e63c63545c1aa9986ed153f002d33c13b7f0f'
  || operations.sources[26].predecessor.sha256 !== '1ccabbab672b33d5bca9dfd6958c052aa3a2bab08d05d7c4fc3d59ad5e8f2381'
  || operations.sources[25].predecessor.sha256 !== '78bc6987f0795a6d3d769f250723d07177d5e83462814a52ced8a387b006ad67'
  || operations.sources[24].predecessor.sha256 !== '1f70dd3c603ccc044f57c39bd202c738636f0a031df9c0dbb002868e35ebb799'
  || operations.sources[23].predecessor.sha256 !== '78b9225c82de1dc3888abfa27cca2e348be325e1957d58e66e702c5a75e21866'
  || operations.sources[22].predecessor.sha256 !== '593c73291e5dc6e0249206b310bc83594f2379de111aaa9388255c0666c9f31b'
  || operations.sources[0].predecessor.sha256 !== combination.sources[0].current.sha256
  || operations.sources[1].predecessor.sha256 !== promoter.sources[1].current.sha256
  || operations.sources[2].predecessor.sha256 !== '35d7a2137e46a1fd3afa5e19dd3e100caba134b7e4d42b53092c397ff49d9ed4'
  || operations.sources[3].predecessor.sha256 !== '3f9ba6324dd14b45cba742d7f9c379c5b9628591459019495a78618d74f0c0c0'
  || operations.sources[4].predecessor.sha256 !== '0bd650315df35506b681a39eb86e5811c7a39c2eb2a204c0e0c4d1ead64bac21'
  || operations.sources[5].predecessor.sha256 !== '45665ac63051776727f67efdb994f9e03333958beaa6f39f9f7c90802b053069'
  || operations.sources[6].predecessor.sha256 !== '4e7c0452cf39c0b9f26e16ef413a21c94415cf58876a6a741dd4046afcd82738'
  || operations.sources[7].predecessor.sha256 !== '16cee577838288e80ed4678fa548a7fa58ad047d070acd52a61efd6e012de61c'
  || operations.sources[8].predecessor.sha256 !== 'c3c105e3388895298be4312c94fac4399d03b45038b47fcb2f799dcefe6b74e2'
  || operations.sources[9].predecessor.sha256 !== '15a178de073cc1b7bbbbd9a875cfcc4fc766fb670ff8824643477c0730924174'
  || operations.sources[10].predecessor.sha256 !== '6f0258e4096c752d4e0022874c5bfb646772e4ae8f24b995719b46ed389e3081'
  || operations.sources[11].predecessor.sha256 !== '487b197823605e268a2c096fc0838c358648fb87346362f2c8967e5aaaa8f1ff'
  || operations.sources[12].predecessor.sha256 !== 'c1970f8bd1f5e1c755b1e7dd345a964b0633d614db5d382dd134fabd2478700f'
  || operations.sources[13].predecessor.sha256 !== 'd18eee3c4c0dc257f202aa5d6e89b364de18cf651fbf942c72392c0d8b067109'
  || operations.sources[14].predecessor.sha256 !== 'f7f661143d1c7a7bd6ef06cb7ddb97cd78ed343e4b251ca2481e703691f85e7e'
  || operations.sources[16].predecessor.sha256 !== '2e106763549f533113f110666e18948cdd3998af3288016b4f35ada1b889e7e7'
  || operations.sources[21].predecessor.sha256 !== 'f9834e4ec9d08b34237dc42fe546df1df7e8f3cace332cd4bb232d7eb8f11f7f'
  || operations.sources[20].predecessor.sha256 !== 'dbd2fbdde6f1cb88a6d173ad977dd3d65ef826b11e33b6693374c1e1517e9bf9'
  || operations.sources[19].predecessor.sha256 !== '6a16cacfaba9461b80bf9d8d3aab18f65bcf166fd2f1f4bc32ce3a52d4e286dd'
  || operations.sources[18].predecessor.sha256 !== 'ab5890fba413ee7b4ec420b04eb929a6a6e477888e37156b5e4e91b56121b9c7'
  || operations.sources[17].predecessor.sha256 !== '13c3c28311981575d0259aad2526b6ee00feb993d8c83045dcc58f13403a7bb6'
  || operations.sources[15].predecessor.sha256 !== 'fa5e87dad17a3bd8413b5d04703f1c26785cd1e7eac3f0446a4f024d60fa7f97'
  || operations.report.insertions.length !== 674
  || operations.report.predecessor.sha256 !== combination.report.current.sha256) {
  throw Error('Admin legacy operations historical proof scope differs');
}

const consumerRaw = readFileSync(resolve(__dirname, '../fixtures/consumer-coupon-image-predecessor-20261218.json'));
if (sha(consumerRaw) !== '145fb029c66900bdc0f18ccb3eab2390b215ba7ac5f6fddc95fdb210fde97122')
  throw Error('Consumer coupon and image proof differs');
const consumer = JSON.parse(decode(consumerRaw));
const [consumerRoute, staff] = consumer.sources;
if (consumer.schema !== 'consumer-coupon-image-predecessor/v1'
  || consumer.predecessorCommit !== 'e1cd4f9b6a38494e36ce372c7482fdb90537d709'
  || consumer.predecessorTree !== '22414cfae1e02dc270d8462e19d9ce0f64ca6c7b'
  || consumer.sources.length !== 2 || consumerRoute.file !== 'workers-ts/src/routes/v1/index.ts'
  || consumerRoute.predecessor.sha256 !== '94c1665b683c71031bb557f2ccf4cdb5afd2919c8b04fdb8746782d5ab0f7dc3'
  || consumerRoute.inverseEdits.length !== 1 || consumerRoute.inverseEdits[0].offset !== consumerRoute.predecessor.bytes
  || consumerRoute.inverseEdits[0].beforeBase64 !== '' || staff.file !== paths[2]
  || staff.predecessor.sha256 !== proof.sources[2].current.sha256)
  throw Error('Consumer coupon and image predecessor scope differs');

const switchRaw = readFileSync(resolve(__dirname, '../fixtures/consumer-account-switch-predecessor-20261220.json'));
if (sha(switchRaw) !== '21d33c31b9d583109bb0e6b14f4a539e9a5e3cb403416a960b7e275dd32fa87f')
  throw Error('Consumer switch proof differs');
const accountSwitch = JSON.parse(decode(switchRaw));
const [switchRoute] = accountSwitch.sources;
if (accountSwitch.schema !== 'consumer-account-switch-predecessor/v1'
  || accountSwitch.predecessorCommit !== 'f299c280942ea4f86e699f1f0ea1d3e5d7de66fa'
  || accountSwitch.predecessorTree !== '66e0952d708eeb1322e7056075527c300f0204ae'
  || accountSwitch.sources.length !== 1 || switchRoute.file !== consumerRoute.file
  || JSON.stringify(switchRoute.predecessor) !== JSON.stringify(consumerRoute.current)
  || switchRoute.inverseEdits.length !== 1 || switchRoute.inverseEdits[0].offset !== consumerRoute.current.bytes
  || switchRoute.inverseEdits[0].beforeBase64 !== '')
  throw Error('Consumer switch predecessor scope differs');

const cancelRaw = readFileSync(resolve(__dirname, '../fixtures/consumer-account-cancellation-predecessor-20261220.json'));
if (sha(cancelRaw) !== 'e86fb167aea864b375accc9ab3fc08283be3adbea8c320ba00c74a8a35b76b77') throw Error('Consumer cancellation proof differs');
const cancellation = JSON.parse(decode(cancelRaw));
const [cancelRoute, settings, settingsRuntime] = cancellation.sources;
if (cancellation.schema !== 'consumer-account-cancellation-predecessor/v1'
  || cancellation.predecessorCommit !== 'e96ddc1303cecf67dd5a6684287754784a36b783'
  || cancellation.predecessorTree !== '143907cf0ec6c5b726002069a4d580c942a28567'
  || cancellation.sources.length !== 3 || settingsRuntime.file !== 'view/uniapp-ts/scripts/account-settings-runtime.test.cjs'
  || settingsRuntime.inverseEdits.length !== 3 || cancelRoute.file !== switchRoute.file
  || JSON.stringify(cancelRoute.predecessor) !== JSON.stringify(switchRoute.current)
  || cancelRoute.inverseEdits.length !== 1 || cancelRoute.inverseEdits[0].offset !== switchRoute.current.bytes
  || cancelRoute.inverseEdits[0].beforeBase64 !== '' || settings.file !== 'view/uniapp-ts/src/pages/user/settings.vue'
  || settings.inverseEdits.length !== 2 || settings.inverseEdits.some(row => row.beforeBase64 !== ''))
  throw Error('Consumer cancellation predecessor scope differs');
const loginRaw = readFileSync(resolve(__dirname, '../fixtures/primary-store-login-route-predecessor-20261220.json'));
if (sha(loginRaw) !== 'a5d8bf3a4307e1c963a9ddde4e7653b26f82f912732860d8a5aa683813d60902') throw Error('Primary store route proof differs');
const storeLogin = JSON.parse(decode(loginRaw));
const [loginRoute] = storeLogin.sources;
if (storeLogin.schema !== 'primary-store-login-route-predecessor/v1' || storeLogin.sources.length !== 1
  || storeLogin.predecessorCommit !== '9fae5215319128719852ae9a8e8b2bd68232e534'
  || storeLogin.predecessorTree !== '2e9943665cc1ca0cf9513873d83d3cf22b612011'
  || loginRoute.file !== cancelRoute.file || JSON.stringify(loginRoute.predecessor) !== JSON.stringify(cancelRoute.current)
  || loginRoute.inverseEdits.length !== 1 || loginRoute.inverseEdits[0].offset !== cancelRoute.current.bytes
  || loginRoute.inverseEdits[0].beforeBase64 !== '') throw Error('Primary store route predecessor scope differs');
function projectCancellationRuntime(file, source) {
  return projectSource(file, source, {sources:[settingsRuntime]}, 'Consumer cancellation settings runtime');
}
function projectCancellationSettings(file, source) {
  return projectSource(file, source, {sources:[settings]}, 'Consumer cancellation settings');
}

// The transport reader runs before the generic browser predecessor chain.
function projectReminderProviderPredecessor(file, source) {
  return projectSource(file, source, {sources:[operations.reminderProvider]}, 'Work reminder provider');
}
// Current GET mounts and the deferred menu catalog lookup are independent
// of older reports. Verify the whole current and prior image for each.
const readsRaw = readFileSync(resolve(__dirname, '../fixtures/php-ts-reads-predecessor-20261220.json'));
if (sha(readsRaw) !== 'cb5280c3a887d90717cc4a345d7ab2118c31bf29c4b6dfac3c4d97d08ae33f1b')
  throw Error('PHP compatibility reads proof differs');
const reads = JSON.parse(decode(readsRaw));
if (reads.schema !== 'php-ts-reads-predecessor/v1'
  || reads.predecessorCommit !== '943540b8ac8d39703b0274c6508954e6437deffc'
  || JSON.stringify(reads.sources.map(row => row.file)) !== JSON.stringify([
    'workers-ts/src/app.ts', 'workers-ts/src/routes/index.ts', 'workers-ts/src/services/admin/AdminPlatformMenuService.ts',
    'workers-ts/src/controllers/api/v1/PublicController.ts', 'view/admin-ts/src/api/welcomeScopedList.ts',
    'workers-ts/audit/admin-frontend-inventory-current.json', 'workers-ts/test/helpers/migrationMergeSourceBinding.ts',
    'view/admin-ts/functions/adminapi/[[path]].ts',
  ])) throw Error('PHP compatibility reads scope differs');
if (reads.menuCapability.sources.length !== 1
  || reads.menuCapability.sources[0].file !== 'workers-ts/src/migrations/adminPlatformMenuWriteCapability.ts')
  throw Error('Menu capability historical scope differs');
function readAssemblyProof() { return structuredClone(reads); }

const { projectReleaseDependencyPredecessor } = require('./releaseDependencyHistoricalInput.cjs');
function projectReadAssemblyPredecessor(file, source) {
  if (file === 'workers-ts/test/helpers/migrationMergeSourceBinding.ts' ||
      file === 'view/admin-ts/scripts/helpers/express-page-runtime.cjs')
    source = projectReleaseDependencyPredecessor(file, source);
  source = projectSource(file, source, reads, 'PHP compatibility reads');
  // This conditional Cashier check predates D337. The October author test
  // independently pins the image before the conditional check was introduced.
  return projectSource(file, source, reads.menuCapability, 'Platform menu capability');
}
function projectAdminLegacyOperationsPredecessor(file, source) {
  source = projectReadAssemblyPredecessor(file, source);
  // The ERP checkout proof added one block to the pickup reader. Restore
  // its complete prior image before the older search-discovery inverse.
  if (file === 'workers-ts/test/helpers/checkoutPickupHistoricalInput.cjs') {
    if (typeof source !== 'string') throw Error('ERP pickup reader complete current source differs');
    const bytes = Buffer.from(source, 'utf8');
    if (!matches(bytes, {bytes:4270, sha256:'c8635c2f014608ab3ac047e93ac6b39df99340f1ba01e93aac156ec89f18a55a',
      gitBlobSha1:'de64291fa72e6f97ca09fccf0cf2f0d18f632e74'}) || decode(bytes)!==source)
      throw Error('ERP pickup reader complete current source differs');
    const previous = Buffer.concat([bytes.subarray(0,1466), bytes.subarray(3147)]);
    if (!matches(previous, {bytes:2589, sha256:'2bca1806ba1b00f518426e713664b60014a388aab534395877bc106f75d1e02d',
      gitBlobSha1:'dba0c6c803040babec0832956d76475ac9833c44'}))
      throw Error('ERP pickup reader complete predecessor differs');
    return decode(previous);
  }
  if (file === 'workers-ts/src/routes/index.ts') {
    return projectSource(file, source, { sources: [{
      "file": "workers-ts/src/routes/index.ts",
      "current": {
        "bytes": 782,
        "sha256": "4b66708619e3276bcf9bdd3f26792ce7f35873515ca4b96378aeed1dfafff212",
        "gitBlobSha1": "eaf1e6f6f9c5911f38d3546c29bdfffed85d9f69"
      },
      "predecessor": {
        "bytes": 650,
        "sha256": "4fb655f94e4a4ab20156987d06844bae55e45ff4e71bb063372834325a1f1c93",
        "gitBlobSha1": "9e8b7275bac2760e6abbae3946e330be4ea9553b"
      },
      "inverseEdits": [
        {
          "offset": 185,
          "afterBase64": "aW1wb3J0IHsgbm90aWZ5U21zTWVhbCB9IGZyb20gIkAvY29udHJvbGxlcnMvYXBpL3YxL0FkbWluTGVnYWN5U21zUGF5Q29udHJvbGxlciI7Cg==",
          "beforeBase64": ""
        },
        {
          "offset": 666,
          "afterBase64": "YXBpUm91dGVzLnBvc3QoIi9zbXMvcGF5L25vdGlmeSIsIG5vdGlmeVNtc01lYWwpOwo=",
          "beforeBase64": ""
        }
      ]
    }] }, 'SMS notification mount');
  }
  // The D309 controller test now verifies the physical design controller
  // before restoring it. Its own predecessor remains a D313 proof input.
  if (file === 'workers-ts/test/admin-read-legacy-entry-source-continuity.test.ts') {
    const bytes = Buffer.from(source, 'utf8');
    if (!matches(bytes, {bytes:8568, sha256:'d75630dc7eb9cbef49363b9e9bbd1bcaaad81b1f7824a270ffb69e7577250974',
      gitBlobSha1:'3297b08644910146974409bf1c8df88746b81f8f'}) || decode(bytes) !== source)
      throw Error('Design reader complete current source differs');
    const prior = Buffer.concat([bytes.subarray(0,6550),
      Buffer.from("  const actual=native(controller),text=decode(actual),prior=project(controller,text),priorBytes=Buffer.from(prior,'utf8');\n"),
      bytes.subarray(6985,8501), Buffer.from('  expect(image(actual)).toEqual(row.current);\n'), bytes.subarray(8559)]);
    if (!matches(prior, {bytes:8244, sha256:'2b740a0124286c360248df4b8173632f1188f2021c048871f12ea8bbc881b53d',
      gitBlobSha1:'9c071e0ab3f5b06ebf46d858f0df0f54a27c915e'})) throw Error('Design reader complete predecessor differs');
    return decode(prior);
  }
  const beforeStoreLogin = projectSource(file, source, storeLogin, 'Primary store login');
  const beforeCancellation = projectSource(file, beforeStoreLogin, {sources:[cancelRoute]}, 'Consumer cancellation');
  const beforeSwitch = projectSource(file, beforeCancellation, accountSwitch, 'Consumer switch');
  const previous = projectSource(file, beforeSwitch, consumer, 'Consumer coupon and image');
  const dated = projectSource(file, previous, operations, 'Admin legacy operations');
  if (file === operations.sources[35].file) {
    const prior = previous.replace("      } else if (source.file === 'view/admin-ts/src/pages/agent/AgentList.vue') {\n        contents = projectAdminLegacyOperationsPredecessor(source.file, readNative(source.file));\n", '');
    if (sha(Buffer.from(prior)) !== 'd7e1eb587b4ddbd7faa883b67a8c2d2c6996e17838ba080fe32710fd7372a322')
      throw Error('Route tail agent predecessor differs');
  }
  if (file === operations.sources[34].file) {
    const decision = previous.replace('status, body, c.env.APP_KEY);', 'status, body);');
    if (sha(Buffer.from(decision)) !== '9f1642285749f23135deef25257dd240e32ebca7ea092b67d25c1da8ef9c50de')
      throw Error('Withdrawal decision controller predecessor differs');
  }
  return dated;
}

// The provider reader consumes these bytes before the browser history,
// which subsequently receives an older, independently sealed image.
const dailyRaw = readFileSync(resolve(__dirname, '../fixtures/work-daily-reader-predecessor-20261219.json'));
if (sha(dailyRaw) !== 'cc081e87d64c5e715e55a484b4a4228f9ede86382011ae4a55071bf3041b6b41')
  throw Error('Daily reader historical proof differs');
const daily = JSON.parse(decode(dailyRaw));
if (daily.schema !== 'work-daily-reader-predecessor/v1' || daily.sources.length !== 1
  || daily.predecessorCommit !== '20eee7acab4b2e5607bedbf91dbe3856e063c8d3'
  || daily.predecessorTree !== '2ac9d7eaf0a18b399cf3c64e21ec718476080d6f'
  || daily.sources[0].file !== 'workers-ts/src/migrations/auditRuntimeBusinessPrivileges.ts'
  || daily.sources[0].predecessor.sha256 !== '058aa9f7dc02fba29d8fa4db4c34808cfdeb5c0f6cf187c3b55a455b259d68e5'
  || daily.sources[0].inverseEdits.length !== 5) throw Error('Daily reader historical proof scope differs');
const deliveryRaw = readFileSync(resolve(__dirname, '../fixtures/work-delivery-reader-predecessor-20261219.json'));
if (sha(deliveryRaw) !== '698dffd549a58f7612d57e7cd6295ea05f179251df57865ca9b5b0dbb464d497')
  throw Error('Delivery reader historical proof differs');
const delivery = JSON.parse(decode(deliveryRaw));
if (delivery.schema !== 'work-delivery-reader-predecessor/v1' || delivery.sources.length !== 1
  || delivery.predecessorCommit !== '4e185e89bc69792275ed879ca48a624c39fa14f6'
  || delivery.predecessorTree !== 'f27c16907bbada36c7021388cef422aecf20be7e'
  || delivery.sources[0].file !== daily.sources[0].file
  || delivery.sources[0].predecessor.sha256 !== daily.sources[0].current.sha256
  || delivery.sources[0].inverseEdits.length !== 5) throw Error('Delivery reader historical proof scope differs');
const groupMetaRaw = readFileSync(resolve(__dirname, '../fixtures/group-metadata-writer-predecessor-20261219.json'));
if (sha(groupMetaRaw) !== 'f37f1bb43cc85076a55908af3c9f06c00974de18854ab6ec41c16c64d7ad69ad')
  throw Error('Group metadata writer historical proof differs');
const groupMeta = JSON.parse(decode(groupMetaRaw));
if (groupMeta.schema !== 'group-metadata-writer-predecessor/v1' || groupMeta.sources.length !== 1
  || groupMeta.predecessorCommit !== 'ec56a0a67c45424c783fb9a6f64ae68baf3bbd94'
  || groupMeta.predecessorTree !== 'd29c3bf70009cc72f0e74d9f092a7db31bf1e85d'
  || groupMeta.sources[0].file !== delivery.sources[0].file
  || groupMeta.sources[0].predecessor.sha256 !== delivery.sources[0].current.sha256
  || groupMeta.sources[0].inverseEdits.length !== 5) throw Error('Group metadata writer historical proof scope differs');
const interfaceRaw = readFileSync(resolve(__dirname, '../fixtures/interface-name-writer-predecessor-20261219.json'));
if (sha(interfaceRaw) !== '769ca11b60d6e374e8b3dc7ae22d9871f8fe878add2ff70fef90956b86985845')
  throw Error('Interface name writer historical proof differs');
const interfaceName = JSON.parse(decode(interfaceRaw));
if (interfaceName.schema !== 'interface-name-writer-predecessor/v1' || interfaceName.sources.length !== 1
  || interfaceName.predecessorCommit !== '48fa83ae3d7510d9f4b2b5eb6d1ef03d45a7cd70'
  || interfaceName.predecessorTree !== 'dc8ef18c54e051cad560a3f8503dee52ca77ca8f'
  || interfaceName.sources[0].file !== groupMeta.sources[0].file
  || interfaceName.sources[0].predecessor.sha256 !== groupMeta.sources[0].current.sha256
  || interfaceName.sources[0].inverseEdits.length !== 6) throw Error('Interface name writer historical proof scope differs');
const catalogRaw = readFileSync(resolve(__dirname, '../fixtures/out-catalog-writer-predecessor-20261219.json'));
if (sha(catalogRaw) !== '623ca9b08f9e69fc3bdf4a95f0dd2fa99a59ee64780b692c7293de6288e9db09')
  throw Error('External catalog writer historical proof differs');
const outCatalog = JSON.parse(decode(catalogRaw));
if (outCatalog.schema !== 'out-catalog-writer-predecessor/v1' || outCatalog.sources.length !== 1
  || outCatalog.predecessorCommit !== 'a03fd18d244916891d8034e7ca329d236a10ab41'
  || outCatalog.predecessorTree !== '65a7ef0728bb7c8d4da312fa73515c564c7a8b21'
  || outCatalog.sources[0].file !== interfaceName.sources[0].file
  || outCatalog.sources[0].predecessor.sha256 !== interfaceName.sources[0].current.sha256
  || outCatalog.sources[0].inverseEdits.length !== 4) throw Error('External catalog writer historical proof scope differs');
const templateRaw = readFileSync(resolve(__dirname, '../fixtures/template-delete-predecessor-20261219.json'));
if (sha(templateRaw) !== '8f96707a5d440c07346af092ede549b05d1e558bee0d3807e06b6f4105ad3ba3')
  throw Error('Template delete historical proof differs');
const templateDelete = JSON.parse(decode(templateRaw));
if (templateDelete.schema !== 'template-delete-predecessor/v1' || templateDelete.sources.length !== 1
  || templateDelete.predecessorCommit !== '088f081156aded7180b88c9dff469b0fa6a354f1'
  || templateDelete.predecessorTree !== '4c32ec5df627f2ae9bd7302914f98e3de74bd52d'
  || templateDelete.sources[0].file !== outCatalog.sources[0].file
  || templateDelete.sources[0].predecessor.sha256 !== outCatalog.sources[0].current.sha256
  || templateDelete.sources[0].inverseEdits.length !== 5) throw Error('Template delete historical proof scope differs');
const liveGoodsRaw = readFileSync(resolve(__dirname, '../fixtures/live-room-goods-predecessor-20261219.json'));
if (sha(liveGoodsRaw) !== '849758691ef729c8fa2ac85e46800f9d4ac7c86d228561569ad1122fbfe48071')
  throw Error('Live room goods historical proof differs');
const liveGoods = JSON.parse(decode(liveGoodsRaw));
if (liveGoods.schema !== 'live-room-goods-predecessor/v1' || liveGoods.sources.length !== 1
  || liveGoods.predecessorCommit !== '6c7a0cf6ac8319d8c11f899a82a1c665bbf002e8'
  || liveGoods.predecessorTree !== 'efd49c2fdad9789fe46e684dd2ba4413119b040a'
  || liveGoods.sources[0].file !== templateDelete.sources[0].file
  || liveGoods.sources[0].predecessor.sha256 !== templateDelete.sources[0].current.sha256
  || liveGoods.sources[0].inverseEdits.length !== 5) throw Error('Live room goods historical proof scope differs');
const liveInsertRaw = readFileSync(resolve(__dirname, '../fixtures/live-goods-insert-predecessor-20261219.json'));
if (sha(liveInsertRaw) !== '9771ebb484dee71949bb38783553d20edc46da9ebcdb545088dc6c84285f6d0c')
  throw Error('Live goods insert historical proof differs');
const liveInsert = JSON.parse(decode(liveInsertRaw));
if (liveInsert.schema !== 'live-goods-insert-predecessor/v1' || liveInsert.sources.length !== 1
  || liveInsert.predecessorCommit !== '4a381314bd2661df723908819edca7a81329f64f'
  || liveInsert.predecessorTree !== '36dc1abbde457d4a636b17d5214521fc0fedad41'
  || liveInsert.sources[0].file !== liveGoods.sources[0].file
  || JSON.stringify(liveInsert.sources[0].predecessor) !== JSON.stringify(liveGoods.sources[0].current)
  || liveInsert.sources[0].inverseEdits.length !== 5) throw Error('Live goods insert historical proof scope differs');
const chatDeleteRaw = readFileSync(resolve(__dirname, '../fixtures/work-chat-delete-predecessor-20261219.json'));
if (sha(chatDeleteRaw) !== 'c32ffae56cb9467b8665d7486a7096a68db5da98a6752899744938ca5a004c05')
  throw Error('Work chat template delete historical proof differs');
const chatDelete = JSON.parse(decode(chatDeleteRaw));
if (chatDelete.schema !== 'work-chat-delete-predecessor/v1' || chatDelete.sources.length !== 1
  || chatDelete.predecessorCommit !== 'f6c965dc840b0da3ec7f70b3423b626f642eed5d'
  || chatDelete.predecessorTree !== '163ee8858d3c8e07ba7adf9d891e6a1c0ffa5b31'
  || chatDelete.sources[0].file !== liveInsert.sources[0].file
  || JSON.stringify(chatDelete.sources[0].predecessor) !== JSON.stringify(liveInsert.sources[0].current)
  || chatDelete.sources[0].inverseEdits.length !== 5) throw Error('Work chat template delete historical proof scope differs');
function projectChatDeletePredecessor(file, source) {
  return projectSource(file, source, chatDelete, 'Work chat template delete');
}
function projectLiveInsertPredecessor(file, source) {
  return projectSource(file, projectChatDeletePredecessor(file,source), liveInsert, 'Live goods insert');
}
function projectLiveRoomGoodsPredecessor(file, source) {
  return projectSource(file, projectLiveInsertPredecessor(file,source), liveGoods, 'Live room goods insert');
}
function projectTemplateDeletePredecessor(file, source) {
  return projectSource(file, projectLiveRoomGoodsPredecessor(file, source), templateDelete, 'Template delete');
}
function projectOutCatalogPredecessor(file, source) {
  return projectSource(file, projectTemplateDeletePredecessor(file, source), outCatalog, 'External catalog writer');
}
function projectInterfaceNamePredecessor(file, source) {
  return projectSource(file, projectOutCatalogPredecessor(file, source), interfaceName, 'Interface name writer');
}
function projectGroupMetadataPredecessor(file, source) {
  return projectSource(file, projectInterfaceNamePredecessor(file, source), groupMeta, 'Group metadata writer');
}
function projectDeliveryReaderPredecessor(file, source) {
  return projectSource(file, projectGroupMetadataPredecessor(file, source), delivery, 'Delivery reader');
}
function projectDailyReaderPredecessor(file, source) {
  return projectSource(file, projectDeliveryReaderPredecessor(file, source), daily, 'Daily reader');
}

function readAdminLegacyOperationsReportProof() {
  return structuredClone(operations.report);
}

function projectAdminCombinationStatisticsPredecessor(file, source) {
  return projectSource(file, source, combination, 'Combination statistics');
}

function readAdminCombinationStatisticsReportProof() {
  return structuredClone(combination.report);
}

function projectSource(file, source, proof, label) {
  const row = proof.sources.find(item => item.file === file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error(label + ' complete current source differs');
  const bytes = Buffer.from(source, 'utf8');
  if (!matches(bytes, row.current) || decode(bytes) !== source) throw Error(label + ' complete current source differs');
  const parts = [];
  let cursor = 0;
  let previousOffset = -1;
  for (const edit of row.inverseEdits) {
    const after = base64(edit.afterBase64);
    const before = base64(edit.beforeBase64);
    const offset = edit.offset;
    if (!Number.isSafeInteger(offset) || offset <= previousOffset || offset < cursor || offset + after.length > bytes.length
      || (!after.length && !before.length) || !bytes.subarray(offset, offset + after.length).equals(after)) {
      throw Error(label + ' exact source inverse differs');
    }
    parts.push(bytes.subarray(cursor, offset), before);
    cursor = offset + after.length;
    previousOffset = offset;
  }
  const previous = Buffer.concat([...parts, bytes.subarray(cursor)]);
  if (!matches(previous, row.predecessor)) throw Error(label + ' complete predecessor source differs');
  return decode(previous);
}

function projectAdminPromoterListPredecessor(file, source) {
  return projectSource(file, source, promoter, 'Promoter list');
}

function projectAdminProductShippingTemplatePredecessor(file, source) {
  return projectSource(file, source, proof, 'Freight template');
}

function readAdminPromoterListReportProof() {
  return structuredClone(promoter.report);
}

function readAdminProductShippingTemplateReportProof() {
  return structuredClone(proof.report);
}

module.exports = {
  readAssemblyProof, projectReadAssemblyPredecessor,
  projectCancellationRuntime, projectCancellationSettings,
  readConsumerRouteProof: () => structuredClone(consumerRoute),
  projectReminderProviderPredecessor, projectChatDeletePredecessor, projectLiveInsertPredecessor, projectLiveRoomGoodsPredecessor, projectTemplateDeletePredecessor, projectOutCatalogPredecessor, projectInterfaceNamePredecessor, projectGroupMetadataPredecessor, projectDeliveryReaderPredecessor, projectDailyReaderPredecessor, projectAdminLegacyOperationsPredecessor, readAdminLegacyOperationsReportProof,
  projectAdminCombinationStatisticsPredecessor, readAdminCombinationStatisticsReportProof,
  projectAdminProductShippingTemplatePredecessor, readAdminProductShippingTemplateReportProof,
  projectAdminPromoterListPredecessor, readAdminPromoterListReportProof,
};
