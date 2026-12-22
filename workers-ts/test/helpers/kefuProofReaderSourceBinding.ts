import { projectReleaseDependencyPredecessor } from './releaseHistoricalInput';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectSeckillVisibilityPredecessor } from './seckillVisibilitySourceBinding';
import { projectApprovedDependencyPredecessor } from './approvedDependencySourceBinding';
import { projectCatalogueAddressHistoricalInput, projectIntegralCouponWorkHistoricalInput } from './providerHistoricalInputs';
import { projectSearchDiscoveryHistoricalInput } from './searchDiscoveryHistoricalInput';
import { projectAdminFormSettingsLogoutHistoricalInput } from './adminFormSettingsLogoutHistoricalInput';

interface Image { bytes: number; sha256: string; gitBlobSha1: string }
interface Proof {
  version: number;
  predecessorCommit: string;
  sources: Array<{
    file: string;
    current: Image;
    predecessor: Image;
    inverseEdits: Array<{ start: number; after: string[]; before: string[] }>;
  }>;
}

const file = resolve(import.meta.dirname, '../fixtures/kefu-proof-reader-source-binding-20261202.json');
const raw = readFileSync(file);
const sha256 = (source: string | Buffer) => createHash('sha256').update(source).digest('hex');
if (sha256(raw) !== '21f06fb72cb87adaa7b6cacea3eaf5b6522efeeb85a94d56fb3f0812770fdcac') throw Error('Kefu proof reader evidence differs');
const proof: Proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw));
if (proof.version !== 1 || proof.predecessorCommit !== '4cf1d188172c18e45cbfdf8939045dfae1e5359e') {
  throw Error('Kefu proof reader origin differs');
}

const cashierRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/assisted-cashier-scope-predecessor-20261203.json'));
if (sha256(cashierRaw) !== 'b6757e94e6b29fd7d6b664e6e2695d02e9909de3159295432f4038fb93dd298f') throw Error('Assisted cashier source evidence differs');
const cashier: Pick<Proof, 'sources'> = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(cashierRaw));

const recoveryRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/assisted-payment-recovery-predecessor-20261203.json'));
if (sha256(recoveryRaw) !== '70b2ce17d47f290d7180579b1443604e527f00894b0ab33314aafc99a96725a0') throw Error('Assisted payment recovery source evidence differs');
const recovery: Proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(recoveryRaw));
if (recovery.predecessorCommit !== 'c6623b49194d293a0ae7d27e6b7439dbfb944c38') throw Error('Assisted payment recovery predecessor differs');

const walletRefundRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/wallet-refund-fixture-predecessor-20261203.json'));
if (sha256(walletRefundRaw) !== '68156a3869fb372970fdc85eaa0604437d8d49bcce93581b4ebc21ad2f8dca04') throw Error('Wallet refund fixture source evidence differs');
const walletRefund: Proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(walletRefundRaw));
if (walletRefund.version !== 1 || walletRefund.predecessorCommit !== 'd92b307ae648de7869777d991c2cb969807ef196' ||
    walletRefund.sources.length !== 1 || walletRefund.sources[0].file !== 'workers-ts/test/helpers/pcCheckoutQuoteFixture.ts') throw Error('Wallet refund fixture predecessor differs');

const presaleRouteRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/presale-route-readonly-predecessor-20261203.json'));
if (sha256(presaleRouteRaw) !== 'd557d7964097479d188c72f70720e916508c2cb9f4b3278c86fe875cad9a9ce1') throw Error('Presale route source evidence differs');
const presaleRoute: Proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(presaleRouteRaw));
if (presaleRoute.version !== 1 || presaleRoute.predecessorCommit !== '14b479a69fac23d74bc611c7f33846f0333e3dbc' ||
    presaleRoute.sources.length !== 1 || presaleRoute.sources[0].file !== 'workers-ts/src/routes/v1/index.ts') throw Error('Presale route predecessor differs');

function matches(source: string, image: Image): boolean {
  const bytes = Buffer.byteLength(source);
  return bytes === image.bytes && sha256(source) === image.sha256 &&
    createHash('sha1').update(`blob ${bytes}\0`).update(source).digest('hex') === image.gitBlobSha1;
}

/** Reconstruct the three unmodified test readers used by the dated Kefu and
 * public product proofs, including the complete pre-change Git blob identity. */
export function projectKefuProofReaderPredecessor(file: string, source: string): string {
  if (file === 'workers-ts/test/purchased-label-operations-source-continuity.test.ts' || file === 'view/admin-ts/package.json')
    return projectReleaseDependencyPredecessor(file, source);
  // The dated Kefu order proof pins this complete provider helper source.
  // Restore its exact physical D291 successor before the old Kefu layers.
  if (file === 'workers-ts/test/helpers/providerTransportSourceContinuity.ts')
    source = projectAdminFormSettingsLogoutHistoricalInput(file, source);
  if (file === 'workers-ts/src/controllers/api/v1/ProductController.ts' || file === 'workers-ts/src/routes/v1/index.ts')
    source = projectSearchDiscoveryHistoricalInput(file, source);
  if (file === 'workers-ts/src/controllers/api/v1/ProductController.ts')
    source = projectCatalogueAddressHistoricalInput(file, source);
  if (file === 'workers-ts/src/services/order/StoreOrderCreateService.ts' || file === 'view/uniapp-ts/scripts/product-coupons-runtime.test.cjs')
    source = projectIntegralCouponWorkHistoricalInput(file, source);
  if (file === 'workers-ts/test/public-product-estimate-source-continuity.test.ts') {
    return projectApprovedDependencyPredecessor(file, projectSeckillVisibilityPredecessor(file, source));
  }
  const route = presaleRoute.sources.find(entry => entry.file === file);
  if (route) source = reverse(route, source);
  const refund = walletRefund.sources.find(entry => entry.file === file);
  if (refund) source = reverse(refund, source);
  const latest = recovery.sources.find(entry => entry.file === file);
  if (latest) source = reverse(latest, source);
  const row = cashier.sources.find(entry => entry.file === file) ?? proof.sources.find(entry => entry.file === file);
  return row ? reverse(row, source) : source;
}

function reverse(row: Proof['sources'][number], source: string): string {
  if (!matches(source, row.current)) throw Error('Kefu proof reader complete current source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let boundary = lines.length;
  for (const { start, after, before } of [...row.inverseEdits].reverse()) {
    if (!Number.isSafeInteger(start) || start < 0 || start + after.length > boundary ||
        !after.every((line, offset) => line === lines[start + offset])) throw Error('Kefu proof reader inverse differs');
    lines.splice(start, after.length, ...before);
    boundary = start;
  }
  const previous = lines.join('');
  if (!matches(previous, row.predecessor)) throw Error('Kefu proof reader complete Git predecessor differs');
  return previous;
}
