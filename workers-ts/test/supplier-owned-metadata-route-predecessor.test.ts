import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readMembershipContinuityHistoricalFile, readRechargeRefundPredecessorFile,
  readRechargeNoticePredecessorFile } from './helpers/rechargeRefundSourceContinuity';

const require = createRequire(import.meta.url);
const {
  projectSupplierOwnedMetadataRoutePredecessor: project, projectSupplierInvoiceRoutePredecessor: invoice,
  projectSupplierTemplatesRoutePredecessor: templates,
  projectSupplierDeliveryRoutePredecessor: delivery,
  projectSupplierExprRoutePredecessor: expr,
  projectSupplierQuickRoutePredecessor: quick,
  projectSupplierRefusalRoutePredecessor: refusal,
  projectSupplierSheetInfoRoutePredecessor: sheet, projectSupplierCopyrightRoutePredecessor: copyright,
}: {
  projectSupplierTemplatesRoutePredecessor: (name: string, source: string) => string;
  projectSupplierDeliveryRoutePredecessor: (name: string, source: string) => string;
  projectSupplierExprRoutePredecessor: (name: string, source: string) => string;
  projectSupplierQuickRoutePredecessor: (name: string, source: string) => string;
  projectSupplierRefusalRoutePredecessor: (name: string, source: string) => string;
  projectSupplierCopyrightRoutePredecessor: (name: string, source: string) => string;
  projectSupplierSheetInfoRoutePredecessor: (name: string, source: string) => string;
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
const templateLines = [
  "supplierapiRoutes.use('/order/express/temp', SupplierSheetInfo.privateResponse);\n",
  "supplierapiRoutes.get('/order/express/temp', SupplierSheetInfo.templates);\n"
];
const quickSource = refusal(route, current);
const exprSource = quick(route, quickSource);
const deliverySource = expr(route, exprSource);
const templateSource = delivery(route, deliverySource);
const copyrightSource = templates(route, templateSource);
const copyrightLines = [
  "import * as SupplierCopyright from '@/controllers/supplier/SupplierCopyrightController';\n",
  "supplierapiRoutes.use('/copyright', SupplierCopyright.privateResponse);\n",
  "supplierapiRoutes.get('/copyright', SupplierCopyright.read);\n"
];
const sheetImport = "import * as SupplierSheetInfo from '@/controllers/supplier/SupplierSheetInfoController';\n";
const sheetPrivacy = "supplierapiRoutes.use('/order/sheet_info', SupplierSheetInfo.privateResponse);\n";
const sheetRead = "supplierapiRoutes.get('/order/sheet_info', SupplierSheetInfo.read);\n";

describe('exact Supplier-owned metadata route successor', () => {
  it('independently binds the full physical route and fully restored D309 image to fixed byte identities', () => {
    const fixture = readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-owned-metadata-route-predecessor-20261208.json'));
    expect(sha(fixture)).toBe('fbe5efac2fd0a3eaf34bb0fb0e21178aca7770db3fad1f0d284f55415d80788d');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-invoice-route-predecessor-20261211.json'))))
      .toBe('2343b64c88e9d912f80ad77f1f193e671786c30a801fd6c0535ac2ec24241b83');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-sheet-info-route-predecessor-20261212.json'))))
      .toBe('7e3280c9941a0dbe589c80a5a0d4e677ad6a6bce14334241e6ccd943d54a012b');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-copyright-route-predecessor-20261212.json'))))
      .toBe('0b1dbab74b76c0e015b772288631434410030be0fa6e4b854af998c8abf3c370');
    expect(sha(readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-waybill-template-route-predecessor-20261212.json'))))
      .toBe('017b7b10fc4a412ba158d2d1d67ce287585e2c347a41bd075f0be5bdd32b861b');
    expect(sha(current)).toBe('2b419b8ec0d2c5c8dc2d9564a6b2e7c54680a8cd8fc1d478bc3aa25c6c0a9022');
    expect(sha(quickSource)).toBe('361aae076abba5b5b01b9c2f315d368710728b29b16449fff2efd7a7b0677e7a');
    expect(sha(exprSource)).toBe('08f03607455b93a725baeade8dfb5bd9ed0992ffd842816cb244125a6cbb131d');
    expect(sha(deliverySource)).toBe('e4ba4cb54aafa3cd56454b39324d0ae4d6f1db995041ea5d9b4fb0d0706e36a6');
    expect(sha(templateSource)).toBe('4977a0dbfef3f80acac653000fa3c899f7f4c0d1e42e882ea574c0e51c014f6b');
    expect(copyrightSource).toBe(templateLines.reduce((s, line) => s.replace(line, ''), templateSource));
    expect(copyrightSource).not.toContain('/order/express/temp');
    expect(sha(copyrightSource)).toBe('550f16deec5ead332452f14eb02e5e9d8fd209871fe6fc87c067f5af96fcf300');
    const sheetSource = copyright(route, copyrightSource);
    expect(sheetSource).toBe(copyrightLines.reduce((s, line) => s.replace(line, ''), copyrightSource));
    expect(sheetSource).not.toContain('SupplierCopyright');
    expect(sha(sheetSource)).toBe('aaeba193ee5d11f9d35541193993b507c7e7931b8cb2e7327ff0710544229f17');
    const invoiceSource = sheet(route, sheetSource);
    expect(invoiceSource).toBe(sheetSource.replace(sheetImport, '').replace(sheetPrivacy, '').replace(sheetRead, ''));
    expect(invoiceSource).not.toContain('SupplierSheetInfo');
    expect(sha(invoiceSource)).toBe('31944cde5c2bcd1e3da94e26292b7ba37b69fcf6f019f6c363cbe73403693954');
    const metadata = invoice(route, invoiceSource);
    expect(metadata).not.toContain('SupplierInvoiceRead');
    expect(sha(metadata)).toBe('caef00f73a87521d5d917909bd633f20cf545f8bfd2e94752062c10e0b115441');
    const previous = project(route, current);
    expect(sha(previous)).toBe('12ef162ddc4676d5d0388deb415b83abb368c7f85a27553423e4112cafd7f1c3');
    expect(previous).not.toContain('SupplierOwnedUserLabels');
    expect(current).toContain("supplierapiRoutes.get('/product/getUserLabel', SupplierOwnedUserLabels.catalog);");
    expect(current).toContain("supplierapiRoutes.get('/product/user-label/catalog', SupplierController.productUserLabelCatalog);");
  });

  it('admits no altered, already restored or unrelated source image into the route inverse', () => {
    for (const invalid of [quickSource, current.replace('SupplierRefusal.submit', 'SupplierRefusal.form')])
      expect(() => refusal(route, invalid)).toThrow('Supplier metadata complete current source differs');
    for (const invalid of [exprSource, quickSource.replace('SupplierCategoryQuickEdit.update', 'SupplierCategory.update')])
      expect(() => quick(route, invalid)).toThrow('Supplier metadata complete current source differs');
    for (const invalid of [deliverySource, exprSource.replace('SupplierSheetInfo.exprTemplates', 'SupplierSheetInfo.templates'),
      exprSource.replace('/order/expr/temp', '/order/express/temp')]) {
      expect(() => expr(route, invalid)).toThrow('Supplier metadata complete current source differs');
    }
    for (const invalid of [templateSource, deliverySource.replace('SupplierDelivery.list', 'SupplierDelivery.other'),
      deliverySource.replace('SupplierDelivery.privateResponse', 'SupplierSheetInfo.privateResponse')]) {
      expect(() => delivery(route, invalid)).toThrow('Supplier metadata complete current source differs');
    }
    for (const line of templateLines) expect(() => templates(route, templateSource.replace(line, ''))).toThrow();
    const sheetSource = copyright(route, copyrightSource);
    for (const invalid of [current, sheetSource, copyrightSource + '\n',
      ...copyrightLines.map(line => copyrightSource.replace(line, '')),
      copyrightSource.replace('SupplierCopyright.read', 'SupplierCopyright.other')])
      expect(() => copyright(route, invalid)).toThrow('Supplier metadata complete current source differs');
    expect(templates('./' + route, current)).toBe(current);
    const invoiceSource = sheet(route, sheetSource), metadata = invoice(route, invoiceSource);
    for (const invalid of [copyrightSource, ...templateLines.map(line => current.replace(line, '')),
      current.replace('SupplierSheetInfo.templates', 'SupplierSheetInfo.read'), sheetSource, ...copyrightLines.map(line => current.replace(line, '')),
      current.replace('SupplierCopyright.read', 'SupplierCopyright.other'), current + '\n', current.slice(1), current.replaceAll('\n', '\r\n'),
      current.replace(sheetImport, ''), current.replace(sheetPrivacy, ''), current.replace(sheetRead, sheetRead + sheetRead),
      current.replace(sheetRead, sheetRead.replace('.get(', '.post(')),
      current.replace('SupplierSheetInfo.read', 'SupplierSheetInfo.list'),
      current.replace('SupplierInvoiceRead.chart', 'SupplierInvoiceRead.list'),
      invoiceSource, metadata, project(route, current)]) {
      expect(invalid).not.toBe(current);
      expect(() => templates(route, invalid)).toThrow('Supplier metadata complete current source differs');
      expect(() => project(route, invalid)).toThrow('Supplier metadata complete current source differs');
    }
    for (const invalid of [current, invoiceSource, sheetSource + '\n', sheetSource.replace(sheetRead, ''),
      sheetSource.replace(sheetImport, ''), sheetSource.replace(sheetPrivacy, ''), sheetSource.replace(sheetRead, sheetRead + sheetRead),
      sheetSource.replace(sheetRead, sheetRead.replace('.get(', '.post(')), sheetSource.replace('SupplierSheetInfo.read', 'SupplierSheetInfo.list')])
      expect(() => sheet(route, invalid)).toThrow('Supplier metadata complete current source differs');
    expect(copyright('./' + route, current)).toBe(current);
    for (const invalid of [current, metadata, invoiceSource + '\n'])
      expect(() => invoice(route, invalid)).toThrow('Supplier metadata complete current source differs');
    expect(sheet('./' + route, current)).toBe(current);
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
