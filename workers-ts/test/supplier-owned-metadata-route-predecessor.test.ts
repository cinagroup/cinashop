import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readMembershipContinuityHistoricalFile, readRechargeRefundPredecessorFile,
  readRechargeNoticePredecessorFile } from './helpers/rechargeRefundSourceContinuity';

const require = createRequire(import.meta.url);
const { projectSupplierOwnedMetadataRoutePredecessor: project, projectSupplierInvoiceRoutePredecessor: invoice,
  projectSupplierLoginPredecessor: login,
  projectSupplierVisitPredecessor: visits,
  projectSupplierVideoPredecessor: video,
  projectSupplierOrderArchivePredecessor: archive,
  projectSupplierIntegralRefundPredecessor: integral,
  projectSupplierManualDispatchPredecessor: manual,
  projectSupplierReferralRoutePredecessor: referrals,
  projectSupplierInvoiceProcessRoutePredecessor: processing,
  projectSupplierCustomerRoutePredecessor: customer,
  projectSupplierIssuedLabelRoutePredecessor: issued,
  projectSupplierReceiptRoutePredecessor: receipt, projectSupplierFulfillmentRoutePredecessor: fulfillment,
  projectSupplierCopyrightRoutePredecessor: copyright, projectSupplierRefusalRoutePredecessor: refusal, projectSupplierWaybillRoutePredecessor: waybill }: {
  projectSupplierLoginPredecessor: (name:string,source:string)=>string;
  projectSupplierVisitPredecessor: (name: string, source: string) => string;
  projectSupplierVideoPredecessor: (name: string, source: string) => string;
  projectSupplierOrderArchivePredecessor: (name: string, source: string) => string;
  projectSupplierIntegralRefundPredecessor: (name: string, source: string) => string;
  projectSupplierManualDispatchPredecessor: (name: string, source: string) => string;
  projectSupplierReferralRoutePredecessor: (name: string, source: string) => string;
  projectSupplierInvoiceProcessRoutePredecessor: (name: string, source: string) => string;
  projectSupplierCustomerRoutePredecessor: (name: string, source: string) => string;
  projectSupplierIssuedLabelRoutePredecessor: (name: string, source: string) => string;
  projectSupplierReceiptRoutePredecessor: (name: string, source: string) => string;
  projectSupplierFulfillmentRoutePredecessor: (name: string, source: string) => string;
  projectSupplierCopyrightRoutePredecessor: (name: string, source: string) => string;
  projectSupplierRefusalRoutePredecessor: (name: string, source: string) => string;
  projectSupplierWaybillRoutePredecessor: (name: string, source: string) => string;
  projectSupplierInvoiceRoutePredecessor: (name: string, source: string) => string;
  projectSupplierOwnedMetadataRoutePredecessor: (name: string, source: string) => string;
} = require('./helpers/supplierOwnedMetadataRoutePredecessor.cjs');
const { projectSupplierHonoEnvPredecessor: priorTypeView }: {
  projectSupplierHonoEnvPredecessor: (name: string, source: string) => string;
} = require('./helpers/supplierHonoEnvSourceBinding.cjs');
const root = resolve(import.meta.dirname, '../..');
const route = 'workers-ts/src/routes/supplierapi.ts';
const path = resolve(root, route);
const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const current = readFileSync(path, 'utf8');

describe('exact Supplier-owned metadata route successor', () => {
  it('independently binds the full physical route and fully restored D309 image to fixed byte identities', () => {
    const fixture = readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-owned-metadata-route-predecessor-20261208.json'));
    expect(sha(fixture)).toBe('fbe5efac2fd0a3eaf34bb0fb0e21178aca7770db3fad1f0d284f55415d80788d');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-invoice-route-predecessor-20261211.json'))))
      .toBe('2343b64c88e9d912f80ad77f1f193e671786c30a801fd6c0535ac2ec24241b83');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-waybill-route-predecessor-20261213.json'))))
      .toBe('689ecfead6eae83a4b86df3a6b5e67dca9dd3f7a1d99ecc842df461eddd3f100');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-refusal-route-predecessor-20261214.json'))))
      .toBe('1772033583d06484ec98cf061a0bb2f094aa1131ed8dab004f40c7be18bedb14');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-copyright-route-predecessor-20261214.json'))))
      .toBe('2a571cdd109b2f28c27877f2d490974c547853c349b3d84c96e3e0faca76af55');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-fulfillment-route-predecessor-20261215.json'))))
      .toBe('674111eed0ab56ebf5a2e0c24f21d141404b545e0f5f90e8eb520c88eafea909');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-receipt-route-predecessor-20261219.json'))))
      .toBe('ae0be447ed34c9afe8ab2ce66b6f31082f72417e9f881d900bc4bbdd7b131b5e');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-issued-label-route-predecessor-20261219.json'))))
      .toBe('a98549ba0a24be193434258fe4834a4fb661d14385f5149a6b43f9da64820844');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-customer-route-predecessor-20261219.json'))))
      .toBe('273bca0d7a23afc69926138f0ac598c32146cf8de66dbd6dc0024e92d825efaf');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-invoice-process-route-predecessor-20261219.json'))))
      .toBe('a902fb807b01b16f25e4f6ba9e22d7737e27689392a533f803f7f5a9fc826375');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-referral-route-predecessor-20261219.json'))))
      .toBe('1da434c054baeec7fdb37166f6a4f82bf1dab23e56e964fd5918903900689e00');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-manual-dispatch-route-predecessor-20261219.json')))).toBe('c8be61f3e5576ca2cb09b8228b21b1da4b6505a7c8d84ff0f679ff09ee11115d');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-integral-refund-route-predecessor-20261219.json')))).toBe('302526d544946b977390f28f0194fc88dc3608b145e5db89c3d0a2e932af9b11');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-order-archive-route-predecessor-20261219.json')))).toBe('76ca8618b01f1649bc5e482e9bf4e389133c0416daf4649e988ce299d3202f27');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-video-grant-route-predecessor-20261219.json')))).toBe('4a8011d4cf3b05f10922335f7e95448119b5249bd784d894717c1ec12cd65c1d');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-visit-route-predecessor-20261219.json')))).toBe('bce35e5c8503bf77ba5b7632e86ae1d390d03ff52f176fe030febd127885aa06');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-login-captcha-route-predecessor-20261219.json')))).toBe('2e0e3533cf08f48e0c6a63d6582e572c799119bd9150a0c92925737c9b393ad0');
    expect(sha(current)).toBe('26ba9bbec64de132dc76da75594a9aeb05a9230aae86f807c975977c644162b4');
    expect(sha(current.replace("supplierapiRoutes.get('/captcha_store', exactSupplierRead, SupplierLoginCaptcha.imageCode);\n",''))).toBe('4a7e0942875ea3a70838ed73189439f97370f80bbf7a7bdaee50cea82db08269');
    const controller = 'workers-ts/src/controllers/supplier/SupplierController.ts';
    const live = readFileSync(resolve(root,controller),'utf8');
    expect(sha(live)).toBe('92233f6460acf1c61510c56972490ac6840eea08eea9f73d12daf754ec050d52');
    expect(sha(project(controller,live))).toBe('790354d0db36c774a80096d744d1035ecafdb469c35b7ea542fe9f0d1e720305');
    expect(()=>project(controller,live.replace('supplierPuzzle.consume','other.consume'))).toThrow();
    expect(()=>project(controller,login(controller,live))).toThrow();
    expect(sha(login(route,current))).toBe('eea40a4c55b91aa9f7ff8212db6c7a5e5333c63ccaa49ec4318ee99b77a831da');
    expect(() => visits(route, current.replace('SupplierCustomerRead.visits', 'SupplierCustomerRead.detail'))).toThrow();
    expect(sha(visits(route, current))).toBe('25b5591b72a01d51e3b99f75e63a5b7c1e3be964f6acfbd4b0f94394d97fdebe');
    expect(sha(video(route, current))).toBe('46f3ee2c1ab7d6730607f091907a57c4ecfe22eef9dfaf1ba7c2d04da1342528');
    expect(sha(archive(route, current))).toBe('1cb39411572a816606417212aa5b9a24e4519b8d33a5a773b7a8b474d4635cad');
    expect(sha(integral(route, current))).toBe('36379e88f763ce43668b80a70850af6bd7c75b6894454c13f54a763d0b1e0b48');
    expect(sha(manual(route, current))).toBe('d97f67999e60b30787a8b945d41a6fd02b7a8a3450bf43c83679c2da7309b904');
    expect(sha(referrals(route, current))).toBe('fd5e2e105d12239ff2454eadc393727d0e42ac43dd2de1acb57eb97447761741');
    const customerSource = processing(route, current);
    expect(customerSource).not.toContain('SupplierInvoiceProcess');
    expect(sha(customerSource)).toBe('0d1132ce41106b868914b394f7229824c4a4f28fb9967ef3805f5b8db65451fd');
    const issuedSource = customer(route, current);
    expect(issuedSource).not.toContain('SupplierCustomerRead');
    expect(sha(issuedSource)).toBe('1298f21ac036a75b826f27b00dcfc38e9703ce1417b59ab013a703fc3daafc6d');
    const receiptSource = issued(route, current);
    expect(receiptSource).not.toContain('SupplierWaybillRead.issuedLabel');
    expect(sha(receiptSource)).toBe('96bff512331c6c276a74c8c8ce2c74aa0cb7ec45a00bd83caedbde0a83a0ea68');
    const fulfillmentSource = receipt(route, current);
    expect(fulfillmentSource).not.toContain('SupplierReceipt');
    expect(sha(fulfillmentSource)).toBe('3253bf4ac86493bab8a579771bced6986658121f884dd6a8fdb8992855bdace3');
    const copyrightSource = fulfillment(route, current);
    expect(copyrightSource).not.toContain('SupplierCategoryQuickEdit');
    expect(sha(copyrightSource)).toBe('edaba4b1cb47bdc4a2ed5db5427aae37123b7463a12553671b60786781649073');
    const refusalSource = copyright(route, current);
    expect(refusalSource).not.toContain('SupplierCopyright');
    expect(sha(refusalSource)).toBe('cc2af31935aff564a2428c7efed1b6e71f2ea2b708c871aeeba65d2ac61143eb');
    const waybillSource = refusal(route, current);
    expect(waybillSource).not.toContain('SupplierOrderRefusal');
    expect(sha(waybillSource)).toBe('99df943612214a639ab5e29bd6c4abe9f968884a304261fa1c99b0e50f63d64d');
    const invoiceSource = waybill(route, current);
    expect(invoiceSource).not.toContain('SupplierWaybillRead');
    expect(sha(invoiceSource)).toBe('31944cde5c2bcd1e3da94e26292b7ba37b69fcf6f019f6c363cbe73403693954');
    const metadata = invoice(route, current);
    expect(metadata).not.toContain('SupplierInvoiceRead');
    expect(sha(metadata)).toBe('caef00f73a87521d5d917909bd633f20cf545f8bfd2e94752062c10e0b115441');
    const previous = project(route, current);
    expect(sha(previous)).toBe('12ef162ddc4676d5d0388deb415b83abb368c7f85a27553423e4112cafd7f1c3');
    expect(previous).not.toContain('SupplierOwnedUserLabels');
    expect(current).toContain("supplierapiRoutes.get('/product/getUserLabel', SupplierOwnedUserLabels.catalog);");
    expect(current).toContain("supplierapiRoutes.get('/product/user-label/catalog', SupplierController.productUserLabelCatalog);");
  });

  it('admits no altered, already restored or unrelated source image into the route inverse', () => {
    for (const invalid of [current + '\n', current.slice(1),
      current.replace('SupplierLoginCaptcha.imageCode','SupplierLoginCaptcha.challenge'),
      login(route,current), current.replace('SupplierLoginCaptcha.verify','SupplierLoginCaptcha.enabled'), current.replace("SupplierInvoiceRead.chart", "SupplierInvoiceRead.list"),
      archive(route, current), current.replace('SupplierOrderArchive.batch', 'SupplierOrderArchive.remove'),
      integral(route, current), current.replace('SupplierIntegralRefund.save', 'SupplierIntegralRefund.form'),
      current.replace('SupplierManualBatch.submit', 'SupplierManualBatch.privateResponse'), manual(route, current),
      current.replace('SupplierCustomerRead.referrals', 'SupplierCustomerRead.detail'), referrals(route, current),
      current.replace('SupplierInvoiceProcess.save', 'SupplierInvoiceRead.list'), processing(route, current),
      current.replace('SupplierCustomerRead.summary', 'SupplierCustomerRead.detail'), customer(route, current),
      current.replace('SupplierWaybillRead.issuedLabel', 'SupplierWaybillRead.templates'), issued(route, current),
      current.replace('SupplierReceipt.submit', 'SupplierReceipt.privateResponse'), receipt(route, current),
      current.replace('SupplierDelivery.list', 'SupplierWaybillRead.templates'), fulfillment(route, current),
      current.replace('SupplierCopyright.read', 'SupplierCopyright.privateResponse'), copyright(route, current),
      current.replace('SupplierOrderRefusal.save', 'SupplierOrderRefusal.form'), refusal(route, current),
      current.replace('SupplierWaybillRead.templates', 'SupplierWaybillRead.sheetInfo'), waybill(route, current),
      invoice(route, current), project(route, current)])
      expect(() => project(route, invalid)).toThrow('Supplier metadata complete current source differs');
    expect(project('workers-ts/src/routes/other.ts', 'unrelated')).toBe('unrelated');
  });

  it('reconstitutes the original historical Supplier Hono source only at the named membership reader', () => {
    const older = priorTypeView(route, current);
    expect(readMembershipContinuityHistoricalFile(path, 'utf8')).toBe(older);
    const physicalHistoricalBytes = readMembershipContinuityHistoricalFile(path);
    expect(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(physicalHistoricalBytes)).toBe(older);
    expect(readRechargeRefundPredecessorFile(path, 'utf8')).toBe(current);
    expect(readRechargeNoticePredecessorFile(path, 'utf8')).toBe(current);
    expect(readFileSync(path, 'utf8')).toBe(current);
  });
});
