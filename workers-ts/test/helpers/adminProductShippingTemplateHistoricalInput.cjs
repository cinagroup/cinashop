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
if (sha(operationsRaw) !== '6fe1938266b99bc248e3b05f851b32020b3dccaec4fdc603b75e93b5078bb507') {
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
    'workers-ts/test/helpers/migrationMergeSourceBinding.ts'])
  || operations.sources[0].predecessor.sha256 !== combination.sources[0].current.sha256
  || operations.sources[1].predecessor.sha256 !== promoter.sources[1].current.sha256
  || operations.sources[2].predecessor.sha256 !== '35d7a2137e46a1fd3afa5e19dd3e100caba134b7e4d42b53092c397ff49d9ed4'
  || operations.sources[3].predecessor.sha256 !== '3f9ba6324dd14b45cba742d7f9c379c5b9628591459019495a78618d74f0c0c0'
  || operations.sources[4].predecessor.sha256 !== '0bd650315df35506b681a39eb86e5811c7a39c2eb2a204c0e0c4d1ead64bac21'
  || operations.sources[5].predecessor.sha256 !== '45665ac63051776727f67efdb994f9e03333958beaa6f39f9f7c90802b053069'
  || operations.sources[6].predecessor.sha256 !== '4e7c0452cf39c0b9f26e16ef413a21c94415cf58876a6a741dd4046afcd82738'
  || operations.sources[7].predecessor.sha256 !== '16cee577838288e80ed4678fa548a7fa58ad047d070acd52a61efd6e012de61c'
  || operations.report.insertions.length !== 318
  || operations.report.predecessor.sha256 !== combination.report.current.sha256) {
  throw Error('Admin legacy operations historical proof scope differs');
}

// A consumer POST changes the v1 source digest, but no Admin registration.
// Project its source and the Staff test reader before the older exact leaves.
const imageRaw = readFileSync(resolve(__dirname, '../fixtures/legacy-image-base64-predecessor-20261211.json'));
if (sha(imageRaw) !== '72dec3c1ac1e2eb67447e3b0a0ab036f0297e6fea809009b4909f99ac14fd943') {
  throw Error('Legacy image base64 historical proof differs');
}
const image = JSON.parse(decode(imageRaw));
const route = image.sources[0];
const suffix = "import * as LegacyImageBase64 from '@/controllers/api/v1/LegacyImageBase64Controller';\n"
  + "v1Routes.post('/image_base64', LegacyImageBase64.convert);\n";
if (image.schema !== 'legacy-image-base64-predecessor/v1'
  || image.predecessorCommit !== 'adf88edca8c90efa7ede5eae2eae314e52bbd97f'
  || image.predecessorTree !== 'ea80e3eba43eeee24dcd91319a9c5c46a04348a1'
  || JSON.stringify(image.sources.map(row => row.file)) !== JSON.stringify([
    'workers-ts/src/routes/v1/index.ts', 'workers-ts/test/admin-staff-source-binding.test.ts',
  ])
  || route.inverseEdits.length !== 1 || route.inverseEdits[0].offset !== route.predecessor.bytes
  || route.inverseEdits[0].beforeBase64 !== '' || !base64(route.inverseEdits[0].afterBase64).equals(Buffer.from(suffix))
  || image.sources[1].predecessor.sha256 !== proof.sources.find(row => row.file === image.sources[1].file).current.sha256
  || image.report.predecessor.sha256 !== operations.report.current.sha256
  || image.report.rootRouteIndex !== 2 || image.report.routeCount !== operations.report.currentRouteCount) {
  throw Error('Legacy image base64 historical proof scope differs');
}

const waybillRaw = readFileSync(resolve(__dirname, '../fixtures/admin-waybill-coupon-predecessor-20261214.json'));
if (sha(waybillRaw) !== 'da33767d2f92870854c97be691951d86b8511e2f42a40bd915e02814f470b6e6')
  throw Error('Admin waybill and consumer coupon historical proof differs');
const waybill = JSON.parse(decode(waybillRaw));
if (waybill.schema !== 'admin-waybill-coupon-predecessor/v1' || waybill.predecessorCommit !== 'c605c71c6caba0ce991e49d5dbaa32e039c96d45'
  || waybill.sources[0].predecessor.sha256 !== operations.sources[0].current.sha256
  || waybill.sources[1].predecessor.sha256 !== route.current.sha256 || waybill.report.insertions.length !== 4)
  throw Error('Admin waybill and consumer coupon historical scope differs');

const integrationRaw = readFileSync(resolve(__dirname, '../fixtures/admin-d336-integration-20261214.json'));
if (sha(integrationRaw) !== '2667867c4a3954658ceb604fd1705a58bb407bfc2850185291e27eebe3186f56')
  throw Error('D336 integration proof differs');
const integration = JSON.parse(decode(integrationRaw));
if (integration.commit !== 'c3f25191' || integration.report.insertions.length !== 64
  || integration.report.predecessor.sha256 !== waybill.report.current.sha256
  || integration.sources[0].predecessor.sha256 !== waybill.sources[0].current.sha256
  || integration.sources[1].predecessor.sha256 !== operations.sources[1].current.sha256)
  throw Error('D336 integration scope differs');

const cardRaw = readFileSync(resolve(__dirname, '../fixtures/admin-card-template-predecessor-20261214.json'));
if (sha(cardRaw) !== '5be54978d3afee4b9d39ca3739ed6c7cddb10f9b72043d9bac58fcc6aad038c9')
  throw Error('Card template proof differs');
const card = JSON.parse(decode(cardRaw));
if (card.sources[0].predecessor.sha256 !== integration.sources[0].current.sha256
  || card.report.predecessor.sha256 !== integration.report.current.sha256
  || card.report.addedRoute.route.path !== '/export/storeProductCardTemplate') throw Error('Card template scope differs');

const chatRaw = readFileSync(resolve(__dirname, '../fixtures/admin-chat-statistics-predecessor-20261214.json'));
if (sha(chatRaw) !== 'b06f1a7503f5a049b827d3da10026af15d24e895969772d92551ba0fad032390')
  throw Error('Chat statistics proof differs');
const chat = JSON.parse(decode(chatRaw));
if (chat.sources[0].predecessor.sha256 !== card.sources[0].current.sha256
  || chat.report.predecessor.sha256 !== card.report.current.sha256
  || chat.report.addedRoute.route.path !== '/work/group_chat/statistics') throw Error('Chat statistics scope differs');

const groupHistoryRaw = readFileSync(resolve(__dirname, '../fixtures/admin-group-history-predecessor-20261214.json'));
if (sha(groupHistoryRaw) !== '3f20861e626d7e6be5314ee09984052ee8254b877fbe663fdef20a05bd4331ca')
  throw Error('Group history proof differs');
const groupHistory = JSON.parse(decode(groupHistoryRaw));
if (groupHistory.sources[0].predecessor.sha256 !== chat.sources[0].current.sha256
  || groupHistory.report.predecessor.sha256 !== chat.report.current.sha256
  || groupHistory.report.insertions.length !== 8) throw Error('Group history scope differs');

const orderImagesRaw = readFileSync(resolve(__dirname, '../fixtures/admin-order-images-predecessor-20261214.json'));
if (sha(orderImagesRaw) !== 'aa2855541885bf6f73402cc816b937e538f8fc67dec88d3f44f0f89347a77200')
  throw Error('Order images proof differs');
const orderImages = JSON.parse(decode(orderImagesRaw));
if (orderImages.sources[0].predecessor.sha256 !== groupHistory.sources[0].current.sha256
  || orderImages.report.predecessor.sha256 !== groupHistory.report.current.sha256
  || orderImages.report.insertions.length !== 6) throw Error('Order images scope differs');

function projectD336Integration(file, source) {
  const beforeImages = projectSource(file, source, orderImages, 'Order images');
  const beforeGroups = projectSource(file, beforeImages, groupHistory, 'Group history');
  const beforeChat = projectSource(file, beforeGroups, chat, 'Chat statistics');
  return projectSource(file, projectSource(file, beforeChat, card, 'Card template'), integration, 'D336 integration');
}

function projectWaybillCouponPredecessor(file, source) {
  const prior = file === integration.sources[4].file ? source : projectD336Integration(file, source);
  return projectSource(file, prior, waybill, 'Waybill and coupon');
}

function projectLegacyImageBase64Predecessor(file, source) {
  return projectSource(file, projectWaybillCouponPredecessor(file, source), image, 'Legacy image base64');
}

function readLegacyImageBase64ReportProof() {
  return structuredClone({ ...image.report, file: route.file, currentSource: route.current, previousSource: route.predecessor });
}

function projectAdminLegacyOperationsPredecessor(file, source) {
  return projectSource(file, source, operations, 'Admin legacy operations');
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
  readOrderImagesProof: () => structuredClone(orderImages.report),
  readGroupHistoryProof: () => structuredClone(groupHistory.report),
  readChatStatisticsProof: () => structuredClone(chat.report),
  readCardTemplateProof: () => structuredClone(card.report),
  projectD336Integration, readD336Integration: () => structuredClone(integration),
  projectWaybillCouponPredecessor, readWaybillCouponProof: () => structuredClone(waybill),
  projectLegacyImageBase64Predecessor, readLegacyImageBase64ReportProof,
  projectAdminLegacyOperationsPredecessor, readAdminLegacyOperationsReportProof,
  projectAdminCombinationStatisticsPredecessor, readAdminCombinationStatisticsReportProof,
  projectAdminProductShippingTemplatePredecessor, readAdminProductShippingTemplateReportProof,
  projectAdminPromoterListPredecessor, readAdminPromoterListReportProof,
};
