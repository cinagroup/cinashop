import { Buffer } from 'node:buffer';
import { projectReleaseDependencyPredecessor } from './releaseHistoricalInput';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { restoreWorkChannelCategoryAdminInput } from './workChannelCategoryAdminAudit';
import { restoreWorkMomentDetailAdminInput } from './workMomentDetailAdminAudit';
import { projectMembershipAuditReaderPredecessor } from './membershipAuditReaderSourceBinding';
import { projectHomeCouponHistoricalInput } from './homeCouponHistoricalInput';
import { projectInviteDashboardHistoricalInput } from './inviteDashboardHistoricalInput';
import { projectProductCommunityCompilerBudgetHistoricalInput } from './productCommunityCompilerBudgetHistoricalInput';
import { projectAdminFormSettingsLogoutHistoricalInput } from './adminFormSettingsLogoutHistoricalInput';

interface Image { bytes: number; sha256: string; gitBlobSha1: string }
interface Row {
  file: string;
  current: Image;
  predecessor: Image;
  inverseEdits: { start: number; removeBytes: number; restoreUtf8: string }[];
}

const raw = readFileSync(resolve(import.meta.dirname, '../fixtures/provider-historical-inputs-20261202.json'));
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
if (sha(raw) !== 'ea633303a6c51eadf8897d04f102f2da37ace5f6aaa75bb7559820f7f90775bf')
  throw Error('Provider historical inputs proof differs');
const decode = (value: Uint8Array) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(value);
const proof: { readerWiring: Row; sourceHistory: Row[]; noticeInput: Row; membershipInputs: Row[] } = JSON.parse(decode(raw));

const membershipReaderRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/recharge-membership-reader-20261202.json'));
if (sha(membershipReaderRaw) !== 'e506acfcf39b3ab7173b8e7cc946234431fdcb25dea88a13fa438eede64c30c4')
  throw Error('Recharge membership historical reader proof differs');
const membershipReader: Row = JSON.parse(decode(membershipReaderRaw));

const declarationRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/declaration-types-source-binding-20261202.json'));
if (sha(declarationRaw) !== '9f4a39383fe0ac32be346959713b8994762cb5b6688ac0245938b92dce439ff2') throw Error('Declaration type source proof differs');
const declaration: { schema: string; predecessorCommit: string; sources: Row[] } = JSON.parse(decode(declarationRaw));
if (declaration.schema !== 'declaration-types-source-binding/v1' || declaration.predecessorCommit !== 'b962477763264e9517737c15f4320170091cbd51') {
  throw Error('Declaration type source origin differs');
}
const mergeRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/migration-merge-historical-inputs-20261202.json'));
if (sha(mergeRaw) !== '9e566e8bf04aebada08f6b664578e9b90e5b2ea67474d3c4d72b2b142118ab24') throw Error('Migration merge historical input proof differs');
const mergeInputs: { sources: Row[]; readerWiring: Row } = JSON.parse(decode(mergeRaw));
const detailCodeRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/seckill-detail-code-predecessors-20261203.json'));
if (sha(detailCodeRaw) !== '2c6558eef6fde56976c6742b8b5382fabf394216a4515d2a92ed0165a1c313e6') throw Error('Seckill detail-code historical input proof differs');
const detailCode: { sources: Row[] } = JSON.parse(decode(detailCodeRaw));
const detailAuditRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/seckill-detail-audit-predecessors-20261203.json'));
if (sha(detailAuditRaw) !== 'c7563626ae042fe544d441beec3afbd5f3004f20353a82f8b5150ce8eb1972f5') throw Error('Seckill detail audit predecessor proof differs');
const detailAudit: { sources: Row[] } = JSON.parse(decode(detailAuditRaw));
const memberCodeRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/member-payment-code-predecessors-20261202.json'));
if (sha(memberCodeRaw) !== 'bdee8125c09f1d0c0812441c20ee0cab5f6a5bb367d41286b0c4514a4348a5aa') throw Error('Member payment code historical input proof differs');
const memberCode: { sources: Row[] } = JSON.parse(decode(memberCodeRaw));
const scanIngressRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/seckill-scan-ingress-predecessor-20261202.json'));
if (sha(scanIngressRaw) !== '9629dfbe351c22bfc5312af257ad9eda62cb947ba1f950f801ba5a405865e440') throw Error('Seckill scan ingress historical input proof differs');
const scanIngress: Row = JSON.parse(decode(scanIngressRaw));
const subscriberRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/seckill-subscriber-registration-predecessors-20261202.json'));
if (sha(subscriberRaw) !== 'f440ba10eb8e06959df9e9a78f0053bbef50b6ae1beac609031938b87cd18d65') throw Error('Seckill subscriber registration inputs differ');
const subscriber: { auth: Row; callback: Row } = JSON.parse(decode(subscriberRaw));
const firstBindingRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/seckill-first-official-binding-predecessor-20261202.json'));
if (sha(firstBindingRaw) !== '5f838aeadb805ef5877f796cff9b32b26121469a4f1bfcb440e59663a4e5adf6') throw Error('Seckill first official binding input differs');
const firstBinding: { auth: Row } = JSON.parse(decode(firstBindingRaw));
const unionWitnessRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/seckill-union-witness-predecessor-20261202.json'));
if (sha(unionWitnessRaw) !== 'da24dddd32c9862576e22050011280382a0861e5f2dd393d9b4e685bcccd15c7') throw Error('Seckill union witness input differs');
const unionWitness: { auth: Row; callback: Row } = JSON.parse(decode(unionWitnessRaw));
const subscriptionLotteryRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/seckill-subscription-lottery-predecessors-20261203.json'));
if (sha(subscriptionLotteryRaw) !== '3ae34640f519f817768357762325545db007f4ec339e109a9940d06230b9b824') throw Error('Seckill subscription lottery inputs differ');
const subscriptionLottery: { auth: Row; callback: Row; lottery: Row } = JSON.parse(decode(subscriptionLotteryRaw));
const firstFollowRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/seckill-first-follow-news-predecessors-20261203.json'));
if (sha(firstFollowRaw) !== '9f8e5c26f56f761d45e5fa9ecd60f8b585e2d3ca03ad647ff0f7194353d6e701') throw Error('First-follow notification historical inputs differ');
const firstFollow: { lottery: Row; callback: Row; navigation: Row; appEntry: Row } = JSON.parse(decode(firstFollowRaw));
const lotteryLedgerRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/lottery-ledger-predecessor-20261203.json'));
if (sha(lotteryLedgerRaw) !== '1c7c74313a7fea4eb18013f7e83534e932ae09f38591f716a93e50c8114794db') throw Error('Lottery ledger historical input differs');
const lotteryLedger: Row = JSON.parse(decode(lotteryLedgerRaw));
const lotteryReadRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/lottery-read-predecessors-20261203.json'));
if (sha(lotteryReadRaw) !== '0df4f98f4805287cbfb83891153539e82302e9eb2480b1f6f82f6d4081d1ce32') throw Error('Lottery read historical inputs differ');
const lotteryRead: { sources: Row[] } = JSON.parse(decode(lotteryReadRaw));

const adminRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/admin-product-author-historical-inputs-20261202.json'));
if (sha(adminRaw) !== 'b492c3b80fab1368ec6f494e095d8ac50e847797ad3cdc2a3b8020234068f37c') throw Error('Admin product author historical input proof differs');
const adminInputs: { sources: Row[]; readerWiring: Row } = JSON.parse(decode(adminRaw));
const callbackConfigRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/seckill-callback-config-predecessor-20261202.json'));
if (sha(callbackConfigRaw) !== '45bda854489307bbdf90007c4d49ecd4f8fbe98701cf159e6868818f50b74e6b') throw Error('Callback config historical input proof differs');
const callbackConfig: Row = JSON.parse(decode(callbackConfigRaw));
const adminAuthorInputs = [...adminInputs.sources, callbackConfig];
const buyerMethodRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/buyer-payment-method-predecessors-20261203.json'));
if (sha(buyerMethodRaw) !== '7a8e404fdf37a65c396bfbcfe982f7c13ee29b21112115d569c01527f21a8990') throw Error('Buyer payment method historical inputs differ');
const buyerMethod: { controller: Row; settlement: Row } = JSON.parse(decode(buyerMethodRaw));
const balanceRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/order-balance-settlement-predecessor-20261203.json'));
if (sha(balanceRaw) !== '992242ae494013faceaebb35ace240c7b81dd5c93fd2a6b0491d88359992deaa') throw Error('Order balance settlement historical input proof differs');
const balance: Row = JSON.parse(decode(balanceRaw));
const privilegeRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/privilege-catalog-predecessors-20261203.json'));
if (sha(privilegeRaw) !== 'f27893a9c7240d538bd64f7519995101a5e5d6b0a71d8259ae7b78aa85430f2b') throw Error('Privilege catalog historical inputs differ');
const privilege: { manager: Row; financial: Row } = JSON.parse(decode(privilegeRaw));
const tableAccessRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/table-access-predecessor-20261203.json'));
if (sha(tableAccessRaw) !== '2c723d890978f4425292e8ba72da4b491d2abd5188e72707566931fe40baf0b3') throw Error('Table access inventory historical input differs');
const tableAccess: Row = JSON.parse(decode(tableAccessRaw));
const integralQueryRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/integral-batch-query-predecessor-20261203.json'));
if (sha(integralQueryRaw) !== 'cf7afde05b7f17da2a8f68e880d75179393d614e5447417b53191a09880a1792') throw Error('Integral batch query historical input differs');
const integralQuery: Row = JSON.parse(decode(integralQueryRaw));
const businessRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/business-compatibility-predecessors-20261203.json'));
if (sha(businessRaw) !== '2f374f49c084c9b44339377ab1961e50d9e72fb41f587f45f866f23c5cad9808') throw Error('Business compatibility historical inputs differ');
const business: { schema: string; predecessorCommit: string; membership: Row[]; merge: Row[] } = JSON.parse(decode(businessRaw));
if (business.schema !== 'business-compatibility-predecessors/v1' || business.predecessorCommit !== 'c6623b49194d293a0ae7d27e6b7439dbfb944c38') {
  throw Error('Business compatibility historical source origin differs');
}
const financeCombinationRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/finance-combination-predecessors-20261203.json'));
if (sha(financeCombinationRaw) !== '4c0c867b1a9cec7e9b7f564a9b246953c806b865997478283c160570523ce30c') throw Error('Finance and combination historical inputs differ');
const financeCombination: { schema: string; predecessorCommit: string; membership: Row[]; merge: Row[] } = JSON.parse(decode(financeCombinationRaw));
if (financeCombination.schema !== 'finance-combination-predecessors/v1' || financeCombination.predecessorCommit !== 'e8f515ac0fddea0e8327c3f0da74bdc8e6d9e90a') throw Error('Finance and combination history origin differs');
const lotteryInvitationRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/lottery-predecessors-20261203.json'));
if (sha(lotteryInvitationRaw) !== '872bf0c1aff113426b4c1d49a607bf673c074f61d1a023ea0f13117964d7abb3') throw Error('Lottery invitation historical inputs differ');
const lotteryInvitation: { schema: string; predecessorCommit: string; membership: Row[]; merge: Row[] } = JSON.parse(decode(lotteryInvitationRaw));
if (lotteryInvitation.schema !== 'lottery-predecessors/v1' || lotteryInvitation.predecessorCommit !== 'e8f515ac0fddea0e8327c3f0da74bdc8e6d9e90a') throw Error('Lottery invitation history origin differs');
const combinationMergeReaderRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/combination-merge-reader-predecessor-20261203.json'));
if (sha(combinationMergeReaderRaw) !== 'fac633fb0efb4092af2d42e9dbc012d9e7eb501251fc0cac3674eb6db42aa3bc') throw Error('Combination merge historical reader proof differs');
const combinationMergeReader: Row = JSON.parse(decode(combinationMergeReaderRaw));
const businessDisplayRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/business-display-predecessors-20261203.json'));
if (sha(businessDisplayRaw) !== 'ae173b23222415de5ecebdb914f26d949506edad667c4b44034cbfe3696009c7') throw Error('Business display historical inputs differ');
const businessDisplay: { schema: string; predecessorCommit: string; sources: Row[] } = JSON.parse(decode(businessDisplayRaw));
if (businessDisplay.schema !== 'business-display-predecessors/v1' || businessDisplay.predecessorCommit !== 'd92b307ae648de7869777d991c2cb969807ef196') throw Error('Business display history origin differs');
const seckillCatalogMergeReaderRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/seckill-catalog-merge-reader-predecessor-20261203.json'));
if (sha(seckillCatalogMergeReaderRaw) !== '6d0ec53ad5549771ce060e9996270b4fb98cd81336e5a7de2587aab6740901b7') throw Error('Seckill catalogue historical reader proof differs');
const seckillCatalogMergeReader: Row = JSON.parse(decode(seckillCatalogMergeReaderRaw));
const presaleBusinessRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/presale-finance-integral-work-predecessors-20261203.json'));
if (sha(presaleBusinessRaw) !== '849a0dc8a594c53d7dcc95c68c1f29a1429245d155c653eacf427d537f50eb2c') throw Error('Presale finance integral work historical inputs differ');
const presaleBusiness: { schema: string; predecessorCommit: string; sources: Row[] } = JSON.parse(decode(presaleBusinessRaw));
if (presaleBusiness.schema !== 'presale-finance-integral-work-predecessors/v1' || presaleBusiness.predecessorCommit !== '14b479a69fac23d74bc611c7f33846f0333e3dbc') throw Error('Presale finance integral work history origin differs');
const fabRouteRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/fab-route-reconciliation-predecessors-20261203.json'));
if (sha(fabRouteRaw) !== '8ecd91b4120dfd4fe4eff5e0e307a313f9c026959fd62ff1a49efee03c552e86') throw Error('FAB route reconciliation historical inputs differ');
const fabRoute: { schema: string; predecessorCommit: string; sources: Row[]; readerWiring: Row } = JSON.parse(decode(fabRouteRaw));
if (fabRoute.schema !== 'fab-route-reconciliation-predecessors/v1' || fabRoute.predecessorCommit !== 'cf75307557482b2bc30b9575d4f75e45da92abac') throw Error('FAB route reconciliation origin differs');
const integralCouponWorkRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/integral-coupon-work-predecessors-20261203.json'));
if (sha(integralCouponWorkRaw) !== '259871198dddd6a464ff6909cafa1b40dbc753c32b1f3a04923e4740643d3a51') throw Error('Integral exchange coupon and Work historical inputs differ');
const integralCouponWork: { schema: string; predecessorCommit: string; sources: Row[] } = JSON.parse(decode(integralCouponWorkRaw));
if (integralCouponWork.schema !== 'integral-coupon-work-predecessors/v1' || integralCouponWork.predecessorCommit !== 'a870d8e75e4ac74ceb9b6066f4c630ca6e32aa8d') throw Error('Integral coupon Work history origin differs');
const catalogueAddressRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/catalogue-address-route-tail-predecessors-20261204.json'));
if (sha(catalogueAddressRaw) !== '4fee4e4e8dd2ff014b61a3205d16edab12121566e7bcdc37e9c34f2cafa7d4a0') throw Error('Catalogue address and route-tail predecessor inputs differ');
const catalogueAddress: { schema: string; predecessorCommit: string; sources: Row[] } = JSON.parse(decode(catalogueAddressRaw));
if (catalogueAddress.schema !== 'catalogue-address-route-tail-predecessors/v1' || catalogueAddress.predecessorCommit !== '7c4f5eca2a371f8f0d2ef2b8e7123d9ab08facee') throw Error('Catalogue address history origin differs');
// D308 only: these four physical successor paths were unchanged in the old
// PC/Wechat App author manifests. Restore the exact D307 bytes before the
// historical merge reader's no-row fast return; native/current reads stay real.
const pcProjectionAuthorRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/pc-projection-author-predecessors-20261207.json'));
if (sha(pcProjectionAuthorRaw) !== '3f5e77ffc4e4633c6fcf57bd89cae71d697f21a2af45fd30d12d3fea0dbce74b') throw Error('PC and projection historical author inputs differ');
const pcProjectionAuthor: { schema: string; predecessorCommit: string; predecessorTree: string; sources: Row[] } = JSON.parse(decode(pcProjectionAuthorRaw));
const pcProjectionAuthorPaths = [
  'view/pc-ts/src/pages/goods/GoodsSearch.vue',
  'workers-ts/src/migrations/workClientCurrentProjection.ts',
  'workers-ts/src/migrations/workExternalTagCurrentProjection.ts',
  'workers-ts/src/migrations/workGroupChatCurrentProjection.ts',
];
if (pcProjectionAuthor.schema !== 'pc-projection-author-predecessors/v1' ||
    pcProjectionAuthor.predecessorCommit !== '8d312d6270d4d7fe90fdef6ad6062768c8f2efbf' ||
    pcProjectionAuthor.predecessorTree !== 'b77e8b721956718eaacf18525f360713877635cf' ||
    JSON.stringify(pcProjectionAuthor.sources.map(row => row.file)) !== JSON.stringify(pcProjectionAuthorPaths) ||
    pcProjectionAuthor.sources.some(row => row.inverseEdits.length === 0))
  throw Error('PC and projection historical author scope differs');
const membershipInputs = [integralQuery, tableAccess, privilege.manager, balance, subscriber.auth, ...proof.membershipInputs, ...declaration.sources, mergeInputs.readerWiring, adminInputs.readerWiring, ...pcProjectionAuthor.sources];

function matches(bytes: Buffer, image: Image): boolean {
  return bytes.length === image.bytes && sha(bytes) === image.sha256
    && createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') === image.gitBlobSha1;
}

function reverse(row: Row, source: string): string {
  if (typeof source !== 'string') throw Error('Provider historical inputs complete current source differs');
  const current = Buffer.from(source, 'utf8');
  if (!matches(current, row.current)) throw Error('Provider historical inputs complete current source differs');
  const chunks: Buffer[] = [];
  let cursor = 0;
  for (const { start, removeBytes, restoreUtf8 } of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start < cursor
      || removeBytes < 0 || start + removeBytes > current.length) throw Error('Provider historical input inverse differs');
    chunks.push(current.subarray(cursor, start), Buffer.from(restoreUtf8, 'utf8'));
    cursor = start + removeBytes;
  }
  chunks.push(current.subarray(cursor));
  const previous = Buffer.concat(chunks);
  if (!matches(previous, row.predecessor)) throw Error('Provider historical input complete predecessor differs');
  return decode(previous);
}

/** Input to the December 1 historical reader proof. */
export function projectProviderReaderWiring(file: string, source: string): string {
  if (file === privilege.financial.file) return reverse(privilege.financial, source);
  // This entry receives the physical Admin route/permission sources. The
  // original Work/purchased-label layers still require their complete images.
  if (file === 'workers-ts/src/routes/adminapi.ts' || file === 'workers-ts/src/services/admin/AdminPermissionService.ts')
    source = projectAdminFormSettingsLogoutHistoricalInput(file, source);
  if (file === "workers-ts/src/routes/adminapi.ts") {
    source = decode(restoreWorkMomentDetailAdminInput(file, Buffer.from(source, "utf8")));
    source = decode(restoreWorkChannelCategoryAdminInput(file, Buffer.from(source, "utf8")));
  }
  source = projectMembershipAuditReaderPredecessor(file, source);
  if (file === membershipReader.file) return reverse(membershipReader, source);
  return file === proof.readerWiring.file ? reverse(proof.readerWiring, source) : source;
}

/** Input to the November operations/transport proofs after their newer, independently checked layers. */
export function projectProviderHistoricalInput(file: string, source: string): string {
  // Reconstruct the complete pre-shipment provider before the original transport inverse.
  if (file === 'workers-ts/src/services/waybill/CrmebOnePassWaybillProvider.ts') {
    const data = readFileSync(resolve(import.meta.dirname, '../fixtures/app-legacy-operations-predecessors-20261211.json'));
    type Member = Omit<Row, 'inverseEdits'> & { index: number; inverseEdits: {offset: number; afterBytes: number; beforeUtf8: string}[] };
    const members = (JSON.parse(decode(data)) as {members: Member[]}).members.filter(member => member.file === file);
    if (members.length !== 1 || members[0].index !== 3749 || sha(Buffer.from(JSON.stringify(members[0]))) !== 'cb8383ea66eb6ed04db1ee7bb0059ef2862a8b08a8f42831f96e6e03081dfdab')
      throw Error('Shipment provider predecessor differs');
    const member = members[0];
    source = reverse({ ...member, inverseEdits: member.inverseEdits.map(edit =>
      ({ start: edit.offset, removeBytes: edit.afterBytes, restoreUtf8: edit.beforeUtf8 })) }, source);
  }
  // The capacity test reaches this provider readport as physical source;
  // restore its exact D288 image once before applying the older provider proof.
  if (file === 'workers-ts/test/ci-gate-capacity.test.ts')
    source = projectProductCommunityCompilerBudgetHistoricalInput(file, source);
  const row = proof.sourceHistory.find(item => item.file === file);
  return row ? reverse(row, source) : source;
}

export function projectRechargeNoticeInput(file: string, source: string): string {
  return file === proof.noticeInput.file ? reverse(proof.noticeInput, source) : source;
}

const d309LegacyController = 'workers-ts/src/controllers/api/v1/AdminProductDetailDesignController.ts';
// These exact D313 successors were retained unchanged by the October merge.
// The historical early readport must verify the full physical image before
// a later no-row return; neither runtime nor current inventories read this view.
const d313UnchangedInputs = new Set([
  'workers-ts/src/services/supplier/SupplierOfflinePaymentService.ts',
  'workers-ts/src/controllers/api/v1/AdminProductCategoryStyleController.ts',
  'view/supplier-ts/package.json',
  'view/supplier-ts/src/router.ts',
]);
export const isMembershipInput = (file: string) => file === 'workers-ts/test/admin-permission.test.ts' || file === d309LegacyController || d313UnchangedInputs.has(file) || membershipInputs.some(item => item.file === file);

// The declaration-only change predates the inventory query's CHAR(8) fix.
// Restore that exact declaration image before comparing emitted code.
export function projectDeclarationInput(file: string, source: string): string {
  if (file !== 'workers-ts/src/services/product/VirtualProductInventoryService.ts') return source;
  const row = declaration.sources.find(item => item.file === file);
  if (!row) throw Error('Inventory declaration proof missing');
  return reverse({
    file, current: { bytes: 34532, sha256: 'cdb3ed54160c9bc186edd1a3387b2cd7db3c18b054c80e533a7699d91c6da778',
      gitBlobSha1: 'da97cddaed06f01cc78a4d29a2a4f3cb3cc006b5' },
    predecessor: row.current,
    inverseEdits: [{ start: 15291, removeBytes: 159, restoreUtf8: '        unique: storeProductAttrValue.unique,\n' }],
  }, source);
}

export function projectMembershipInput(file: string, source: string): string {
  source = projectDeclarationInput(file, source);
  // The Admin router reaches this older membership reader as actual source.
  if (file === 'view/admin-ts/src/router/index.ts' || file === d309LegacyController || d313UnchangedInputs.has(file)) source = projectAdminFormSettingsLogoutHistoricalInput(file, source);
  if (file === "view/uniapp-ts/src/config/navigation.ts") source = projectIntegralCouponWorkHistoricalInput(file, projectInviteDashboardHistoricalInput(file,source));
  if (file === fabRoute.readerWiring.file) {
    // D278 changes only this historical checkpoint reader's selected test.
    // Restore its complete physical successor before the older FAB wiring.
    source = projectHomeCouponHistoricalInput(file, source);
    source = reverse(fabRoute.readerWiring, source);
  }
  if (file === seckillCatalogMergeReader.file) source = reverse(seckillCatalogMergeReader, source);
  if (file === combinationMergeReader.file) source = reverse(combinationMergeReader, source);
  const lotteryInvitationRow = lotteryInvitation.membership.find(row => row.file === file);
  if (lotteryInvitationRow) source = reverse(lotteryInvitationRow, source);
  const financeCombinationRow = financeCombination.membership.find(row => row.file === file);
  if (financeCombinationRow) source = reverse(financeCombinationRow, source);
  const businessRow = business.membership.find(row => row.file === file);
  if (businessRow) source = reverse(businessRow, source);
  if (file === buyerMethod.settlement.file) source = reverse(buyerMethod.settlement, source);
  if (file === firstFollow.navigation.file) source = reverse(firstFollow.navigation, source);
  if (file === subscriptionLottery.auth.file) source = reverse(subscriptionLottery.auth, source);
  if (file === unionWitness.auth.file) source = reverse(unionWitness.auth, source);
  if (file === firstBinding.auth.file) source = reverse(firstBinding.auth, source);
  // Undo the review version only after matching the complete current controller.
  if (file === 'workers-ts/src/controllers/api/v1/AdminCrudController.ts') source = reverse({
    file, current: {"bytes": 111890, "sha256": "07c35cfa27907b45f4a688cc5d83350f2018ce01903027f9c706563aa11a33f5", "gitBlobSha1": "7427a6f3224a620a067eeca1ab084f9dd6cb27af"},
    predecessor: proof.membershipInputs[2].current,
    inverseEdits: [{"start": 1500, "removeBytes": 107, "restoreUtf8": ""}, {"start": 68486, "removeBytes": 41, "restoreUtf8": ""}, {"start": 68575, "removeBytes": 71, "restoreUtf8": ""}, {"start": 69384, "removeBytes": 176, "restoreUtf8": "  await new UserWithdrawalService(c.get(\"container\")).review(id, status, body.fail_msg);\n"}],
  }, source);
  if (file === 'workers-ts/test/admin-permission.test.ts') source = reverse({
    file, current: {"bytes": 63163, "sha256": "9020ede2f071c7cc12fc2aa2786067953b8171dd8002a5ac8f34a505c0cfacaa", "gitBlobSha1": "92e0494c116ce4816bddb35ba18b701255fb92c4"},
    predecessor: {"bytes": 62783, "sha256": "0e909d50e58a7c05b239c5af04f46102aa5448b9e4d6499ceb40c74801a41d2f", "gitBlobSha1": "7d6c5f0772ed28183ca1d7dd96ddba2a5cdc62b5"},
    inverseEdits: [{"start": 23201, "removeBytes": 476, "restoreUtf8": "      expect(requiredAdminPermission(\"GET\", \"/adminapi/supplier/supplier/login/4\")).toBeNull();\n"}],
  }, source);
  const row = membershipInputs.find(item => item.file === file);
  return row ? reverse(row, source) : source;
}

/** Exact reviewed successor only; runtime and actual frontend builds do not use this view. */
export function projectBusinessDisplayHistoricalInput(file: string, source: string): string {
  const row = businessDisplay.sources.find(item => item.file === file);
  return row ? reverse(row, source) : source;
}

/** Exact current successor input, used only for pinned predecessors. */
export function projectPresaleBusinessHistoricalInput(file: string, source: string): string {
  const row = presaleBusiness.sources.find(item => item.file === file);
  return row ? reverse(row, source) : source;
}

/** Exact reviewed server navigation successor, not a runtime route reader. */
export function projectFabRouteHistoricalInput(file: string, source:string): string {
  const row = fabRoute.sources.find(item=>item.file===file);
  return row ? reverse(row, source) : source;
}

// The D331 manual coupon directory precedes the presale and catalogue
// snapshots in this historical reader. Pin the entire DAO on both sides.
const couponWindowDao: Row = {
  file: 'workers-ts/src/dao/activity/ActivityDaos.ts',
  current: {"bytes": 10950, "sha256": "5ed264dd8f89cf00d07b6d51789f5f89ce4f12d2064e8a1031ebd7459b966432", "gitBlobSha1": "965dd710493012c6de228030f6f481e5704f3212"},
  predecessor: presaleBusiness.sources[0].current,
  inverseEdits: [
    {"start": 241, "removeBytes": 81, "restoreUtf8": ""},
    {"start": 1090, "removeBytes": 110, "restoreUtf8": "    const now = new Date().toISOString();\n    return this.db\n"},
    {"start": 1995, "removeBytes": 231, "restoreUtf8": ""},
  ],
};

/** Verify the inventory write and SKU snapshot before reading the D275 checkout. */
export function projectErpCheckoutPredecessor(file: string, source: string): string {
  if (file !== 'workers-ts/src/services/order/StoreOrderCreateService.ts') return source;
  const original = integralCouponWork.sources[18];
  if (original?.file !== file) throw Error('ERP checkout predecessor differs');
  return reverse({
    file, current: {"bytes": 193669, "sha256": "0e2941fad8e8f90b9a29629bee213183bf2f3eaf83a36559745f887692892ce3", "gitBlobSha1": "9bb2bc969b3011d965b2cdf9f5818b94f210a224"},
    predecessor: original.current,
    inverseEdits: [
      {"start": 145452, "removeBytes": 90, "restoreUtf8": "          .returning({ id: storeProductAttrValue.id });\n"},
      {"start": 153372, "removeBytes": 465, "restoreUtf8": ""},
      {"start": 157578, "removeBytes": 175, "restoreUtf8": ""}
    ],
  }, source);
}

/** The complete D275 physical image is admitted before any older proof layer.
 * This always refuses the predecessor as a new current image. */
export function projectIntegralCouponWorkHistoricalInput(file: string, source: string): string {
  source = projectErpCheckoutPredecessor(file, source);
  // Restore the complete presale finance controller before its older reader.
  if (file === 'workers-ts/src/controllers/api/v1/UserFinanceController.ts') return reverse({
    file, current: {"bytes": 12456, "sha256": "750930561375294da1a98d5dcc5b890b93d8f4cdda583f945e952978a1145b50", "gitBlobSha1": "a6f9942a24349d1a6b2e81ae6f204f9959495c40"},
    predecessor: presaleBusiness.sources[6].current,
    inverseEdits: [{"start": 0, "removeBytes": 259, "restoreUtf8": "import { readWithdrawalApplicationInput } from '@/services/user/UserWithdrawalApplicationInput';\n"}, {"start": 4213, "removeBytes": 711, "restoreUtf8": ""}],
  }, source);
  if (file === couponWindowDao.file) return reverse(couponWindowDao, source);
  const row = integralCouponWork.sources.find(item => item.file === file);
  return row ? reverse(row, source) : source;
}

/** Exact physical D276 inputs, never a current runtime source reader. */
export function projectCatalogueAddressHistoricalInput(file:string,source:string):string {
  const row=catalogueAddress.sources.find(item=>item.file===file);
  return row?reverse(row,source):source;
}

/** Accept the release image delivered by the complete existing historical reader. */
export function projectMigrationMergeInput(file: string, source: string): string {
  // The avatar reader changed on the checkpoint side. The mini-program
  // provider changed on main. Each parent must start at its exact merge image.
  // Both the parent reader and the direct merge suite must verify the
  // identical physical harness before undoing its single import change.
  if (file === 'workers-ts/test/admin-user-filter-source-binding.test.ts') {
    if (sha(Buffer.from(source)) !== '6707915f215bf8e399a0957b73e82df8f5894edc6e1d202f9b14c2f36ec4d410')
      throw Error('User filter replay harness complete current source differs');
    const previous = source.replace("from './helpers/migrationMergeMainReplay'", "from './helpers/migrationMergeMainReport'");
    if (sha(Buffer.from(previous)) !== '4f7f447bca5cd64e51996bf3cd5bf2281eecdae09543225abce2dc224e5f83c7')
      throw Error('User filter replay predecessor differs');
    return previous;
  }
  if (file === 'workers-ts/test/admin-recharge-orders-frontend.test.ts')
    return projectReleaseDependencyPredecessor(file, source);
  const predecessor = file === 'view/admin-ts/src/pages/level/LevelList.vue'
    ? { index: 445, digest: '9f7c883d4dede1255e2aea97f328a389919722af5d6311a35b7e8bba73832c5a' }
    : file === 'workers-ts/src/services/kefu/KefuAuthService.ts'
    ? { index: 3384, digest: '1a2346307a1e2ec81ee329332a3cd7ae2ee457add7eba5c4e54322cd35220d7b' }
    : file === 'workers-ts/test/supplier-order-generations.test.ts'
    ? { index: 5706, digest: '655a8b79a36ca14781a9db7375cf4778e3c6db28c0925ddd68403520cfcaaa33' }
    : file === 'workers-ts/src/services/content/DiyHomeCompatibilityService.ts'
    ? { index: 3312, digest: 'e8ced587eb2e0ea684279352f0e1aee1c8008354bb402284391f28523e1be8d0' }
    : file === 'workers-ts/src/services/wechat/OfficialAccountQrcodeService.ts'
      ? { index: 3753, digest: 'edbb7c066b80c033a6664c62effcdf0fc59b990b18b45e31873c975b46307bd0' }
    : file === 'workers-ts/src/services/wechat/WechatLiveService.ts'
      ? { index: 3762, digest: 'e7f28300d1d91b8cc0bb957c8c90c4b18c634fba6ead0498e68102c06f8fff7e' }
    : file === 'workers-ts/src/services/wechat/WechatMiniProgramCodeService.ts'
      ? { index: 3764, digest: 'f44730cbf2d702a2a09cd006de916f936fc349ac40ed82dcfc8c8af9ac96ec93' }
      : undefined;
  if (predecessor) {
    const data = readFileSync(resolve(import.meta.dirname, '../fixtures/app-legacy-operations-predecessors-20261211.json'));
    type Member = Omit<Row, 'inverseEdits'> & { index: number; inverseEdits: {offset: number; afterBytes: number; beforeUtf8: string}[] };
    const rows = (JSON.parse(decode(data)) as {members: Member[]}).members.filter(row => row.file === file);
    if (rows.length !== 1 || rows[0].index !== predecessor.index || sha(Buffer.from(JSON.stringify(rows[0]))) !== predecessor.digest)
      throw Error('DIY reader predecessor differs');
    const row = rows[0];
    return reverse({ ...row, inverseEdits: row.inverseEdits.map(edit =>
      ({ start: edit.offset, removeBytes: edit.afterBytes, restoreUtf8: edit.beforeUtf8 })) }, source);
  }
  // These physical inputs were verified by the membership and D291
  // early readports and the older independent reader chain before reaching
  // this merge gate. Admit only the complete already restored October image,
  // never apply the physical D291 layer twice or accept a current substitution.
  const restoredAdminImages: Readonly<Record<string, Image>> = {
    'workers-ts/src/services/supplier/SupplierOfflinePaymentService.ts': { bytes: 20471, sha256: 'f7cd1058d2716b55d0f555311f83ccc48cc201d70de48fd16ca65362983228e9', gitBlobSha1: '95d1182c40760780f8229dfd65fa85da3a4a5ce5' },
    'view/admin-ts/src/router/index.ts': { bytes: 31218, sha256: 'ad9f817a57ad1d428570e54ecdf227037e3cebc647f73ce3e78f70a57b7917ef', gitBlobSha1: '573fe496ce8bd8ae91b176b1a003296ffbfdac30' },
    'workers-ts/src/routes/adminapi.ts': { bytes: 128136, sha256: '1886cf7111800759be6d2d9934bd91e1adfad3b849c570abff3f7d99ae4d2860', gitBlobSha1: '70672e175a3fafd69efd42ec52eab9ed00d70b7a' },
    'workers-ts/src/services/admin/AdminPermissionService.ts': { bytes: 149678, sha256: 'c2704f5b91d651e933873c937e647d34341e178565b1bcf671848d13855f4f0c', gitBlobSha1: '631cb44196f78f296c7a963ba93c89a3529c9f8a' },
  };
  const restoredAdmin = Object.hasOwn(restoredAdminImages, file) ? restoredAdminImages[file] : undefined;
  if (restoredAdmin) {
    if (typeof source !== 'string' || !matches(Buffer.from(source, 'utf8'), restoredAdmin))
      throw Error('Admin historical merge complete current source differs');
    return source;
  }

  // This workflow enters through readUniCiHistoricalWorkflow, which already
  // verifies the physical D288 image and all intervening exact inverses to
  // the accepted October merge. Do not apply the physical-source chain twice.
  if (file === '.github/workflows/workers-runtime-linux.yml') {
    if (Buffer.byteLength(source) !== 15950 || createHash('sha256').update(source).digest('hex') !== '95be73a9c5199114841ff8266304bcc6bdf7c8355fb0bece2e249b43cfb69dbd')
      throw Error('Uni historical merge workflow complete current source differs');
    return source;
  }
  // UserActivityController enters through the older seckill/recharge reader,
  // which already peeled its exact physical D277 image. Other selected sources
  // reach the October merge at their physical D277 bytes.
  if (file !== 'workers-ts/src/controllers/api/v1/UserActivityController.ts' &&
      file !== 'workers-ts/src/controllers/api/v1/ProductController.ts' && file !== 'workers-ts/src/routes/v1/index.ts' &&
      file !== 'view/uniapp-ts/src/pages.json' && file !== 'view/uniapp-ts/src/config/navigation.ts')
    source = projectHomeCouponHistoricalInput(file, source);
  // ProductController is already restored by the independent complete Kefu
  // / public-product reader before this historical merge view receives it.
  if (file !== 'workers-ts/src/controllers/api/v1/ProductController.ts')
    source = projectCatalogueAddressHistoricalInput(file, source);
  // These three older readers have already restored their exact physical
  // D275 inputs before the October merge view receives them.
  if (!['view/uniapp-ts/src/config/navigation.ts','workers-ts/src/services/order/StoreOrderCreateService.ts',
    'view/uniapp-ts/scripts/product-coupons-runtime.test.cjs'].includes(file))
    source = projectIntegralCouponWorkHistoricalInput(file, source);
  source = projectFabRouteHistoricalInput(file, source);
  source = projectPresaleBusinessHistoricalInput(file, source);
  source = projectBusinessDisplayHistoricalInput(file, source);
  const lotteryInvitationRow = lotteryInvitation.merge.find(row => row.file === file);
  if (lotteryInvitationRow) source = reverse(lotteryInvitationRow, source);
  const financeCombinationRow = financeCombination.merge.find(row => row.file === file);
  if (financeCombinationRow) source = reverse(financeCombinationRow, source);
  const businessRow = business.merge.find(row => row.file === file);
  if (businessRow) source = reverse(businessRow, source);
  const lotteryReadRow = lotteryRead.sources.find(row => row.file === file);
  if (lotteryReadRow) source = reverse(lotteryReadRow, source);
  if (file === buyerMethod.controller.file) source = reverse(buyerMethod.controller, source);
  const detailCodeSource = detailCode.sources.find(row => row.file === file);
  if (detailCodeSource) return reverse(detailCodeSource, source);
  const auditSource = detailAudit.sources.find(row => row.file === file);
  if (auditSource) source = reverse(auditSource, source);
  if (file === firstFollow.appEntry.file) return reverse(firstFollow.appEntry, source);
  if (file === firstFollow.callback.file) source = reverse(firstFollow.callback, source);
  if (file === lotteryLedger.file) source = reverse(lotteryLedger, source);
  if (file === firstFollow.lottery.file) source = reverse(firstFollow.lottery, source);
  const memberCodeRow = memberCode.sources.find(row => row.file === file);
  if (memberCodeRow) return reverse(memberCodeRow, source);
  if (file === subscriptionLottery.lottery.file) return reverse(subscriptionLottery.lottery, source);
  if (file === subscriptionLottery.callback.file) source = reverse(subscriptionLottery.callback, source);
  if (file === unionWitness.callback.file) source = reverse(unionWitness.callback, source);
  if (file === subscriber.callback.file) source = reverse(subscriber.callback, source);
  const row = file === scanIngress.file ? scanIngress : mergeInputs.sources.find(item => item.file === file);
  return row ? reverse(row, source) : source;
}

/** Restore the product sources read by the accepted October Admin author proofs. */
const attachmentSource = 'workers-ts/src/services/system/AttachmentService.ts';
export const isAdminAuthorInput = (file: string) => file === attachmentSource || adminAuthorInputs.some(row => row.file === file);

export function projectAdminAuthorInput(file: string, source: string): string {
  // Profile, Store and Staff observed exactly this pre-import service. Verify
  // the whole native image and reverse only the pinned attachment edits.
  if (file === attachmentSource) {
    const data = readFileSync(resolve(import.meta.dirname, '../fixtures/app-legacy-operations-predecessors-20261211.json'));
    type Member = Omit<Row, 'inverseEdits'> & { index: number; inverseEdits: {offset: number; afterBytes: number; beforeUtf8: string}[] };
    const rows = (JSON.parse(decode(data)) as {members: Member[]}).members.filter(row => row.file === file);
    if (rows.length !== 1 || rows[0].index !== 3710 || sha(Buffer.from(JSON.stringify(rows[0]))) !== '60a50e519e4486c3d4edebbf797abd942d3b250346551ff51245904b099caae3'
      || rows[0].predecessor.sha256 !== '242ba0d529c6edcd6e753d452c30ddef116937f26441303a1c3f41617efd681e')
      throw Error('Attachment import predecessor differs');
    const row = rows[0];
    return reverse({ ...row, inverseEdits: row.inverseEdits.map(edit =>
      ({ start: edit.offset, removeBytes: edit.afterBytes, restoreUtf8: edit.beforeUtf8 })) }, source);
  }
  const row = adminAuthorInputs.find(item => item.file === file);
  return row ? reverse(row, source) : source;
}
