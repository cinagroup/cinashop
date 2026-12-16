'use strict';
// Test-only exact fully bound D309 route image. Current imports, router tests,
// and route inventory continue to read the actual source.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = value => createHash('sha256').update(value).digest('hex');
const identity = source => ({
  bytes: Buffer.byteLength(source), sha256: sha(source),
  gitBlobSha1: createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex'),
});
const same = (source, image) => typeof source === 'string' &&
  JSON.stringify(identity(source)) === JSON.stringify(image);
const raw = readFileSync(resolve(__dirname, '../fixtures/supplier-owned-metadata-route-predecessor-20261208.json'));
if (sha(raw) !== 'fbe5efac2fd0a3eaf34bb0fb0e21178aca7770db3fad1f0d284f55415d80788d') throw Error('Supplier metadata immutable route predecessor proof differs');
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw));
const file = 'workers-ts/src/routes/supplierapi.ts';
if (proof.schema !== 'supplier-owned-metadata-route-predecessor/v1' ||
  proof.predecessorCommit !== '11e0d7e0ffd09608a319a2e299eb7611bd0d57cc' ||
  proof.predecessorTree !== 'ac35b6d0fe9fc69ead455201e63cb32905b1fbcc' ||
  proof.source?.file !== file || !Array.isArray(proof.source.inverseEdits) || proof.source.inverseEdits.length !== 3)
  throw Error('Supplier metadata exact route predecessor scope differs');
const invoiceRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-invoice-route-predecessor-20261211.json'));
if (sha(invoiceRaw) !== '2343b64c88e9d912f80ad77f1f193e671786c30a801fd6c0535ac2ec24241b83')
  throw Error('Supplier invoice immutable route predecessor proof differs');
const invoice = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(invoiceRaw));
if (invoice.schema !== 'supplier-invoice-route-predecessor/v1' || invoice.source.file !== file ||
    invoice.predecessorCommit !== 'ed9f12727f793abb7ced65de568c4eb1f739dde0' ||
    invoice.predecessorTree !== '730350879f2defda205f37cd765ea88b9aaa7a80' ||
    JSON.stringify(invoice.source.predecessor) !== JSON.stringify(proof.source.current) ||
    invoice.source.inverseEdits.length !== 3)
  throw Error('Supplier invoice exact route predecessor scope differs');

const sheetRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-sheet-info-route-predecessor-20261212.json'));
if (sha(sheetRaw) !== '7e3280c9941a0dbe589c80a5a0d4e677ad6a6bce14334241e6ccd943d54a012b')
  throw Error('Supplier sheet info immutable route predecessor proof differs');
const sheet = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(sheetRaw));
if (sheet.schema !== 'supplier-sheet-info-route-predecessor/v1' || sheet.source.file !== file ||
    sheet.predecessorCommit !== '6f452458da285b221c065b53fdf7bc25831c1440' ||
    sheet.predecessorTree !== '1b6cb33fd55542d42bfb465850799234f89e48c5' ||
    JSON.stringify(sheet.source.predecessor) !== JSON.stringify(invoice.source.current) ||
    sheet.source.inverseEdits.length !== 3 ||
    !sheet.source.inverseEdits.every(edit => edit.after.length === 1 && edit.before.length === 0))
  throw Error('Supplier sheet info exact route predecessor scope differs');

const copyrightRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-copyright-route-predecessor-20261212.json'));
if (sha(copyrightRaw) !== '0b1dbab74b76c0e015b772288631434410030be0fa6e4b854af998c8abf3c370')
  throw Error('Supplier copyright immutable route predecessor proof differs');
const copyright = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(copyrightRaw));
if (copyright.schema !== 'supplier-copyright-route-predecessor/v1' || copyright.source.file !== file ||
    copyright.predecessorCommit !== 'de357bb33edce3a926cf7a710271836832d02c3e' ||
    copyright.predecessorTree !== 'ef7edfc4acdb5449a63076dce287631cdf46ee85' ||
    JSON.stringify(copyright.source.predecessor) !== JSON.stringify(sheet.source.current) ||
    copyright.source.inverseEdits.length !== 3 ||
    !copyright.source.inverseEdits.every(edit => edit.after.length === 1 && edit.before.length === 0))
  throw Error('Supplier copyright exact route predecessor scope differs');

const templatesRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-waybill-template-route-predecessor-20261212.json'));
if (sha(templatesRaw) !== '017b7b10fc4a412ba158d2d1d67ce287585e2c347a41bd075f0be5bdd32b861b')
  throw Error('Supplier template route predecessor proof differs');
const templates = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(templatesRaw));
if (templates.schema !== 'supplier-waybill-template-route-predecessor/v1' || templates.source.file !== file ||
    templates.predecessorCommit !== '960a8ea395cec1877cd333a1f765853078c3966f' ||
    templates.predecessorTree !== '70c49690d24c1006d006979365203a95998924d0' ||
    JSON.stringify(templates.source.predecessor) !== JSON.stringify(copyright.source.current) ||
    templates.source.inverseEdits.length !== 2 ||
    !templates.source.inverseEdits.every(edit => edit.after.length === 1 && edit.before.length === 0))
  throw Error('Supplier template exact route predecessor scope differs');

const deliveryRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-delivery-list-route-predecessor-20261214.json'));
if (sha(deliveryRaw) !== 'ba7c8127a1babb6d783ee2bab8d9861b4134e154e080a62019708545ea017a21')
  throw Error('Supplier delivery immutable route predecessor proof differs');
const delivery = JSON.parse(deliveryRaw.toString('utf8'));
if (delivery.schema !== 'supplier-delivery-list-route-predecessor/v1' || delivery.source.file !== file ||
    delivery.predecessorCommit !== 'c605c71c6caba0ce991e49d5dbaa32e039c96d45' ||
    delivery.predecessorTree !== '5a9b447ede0942bc69a3a3aee02fe503dedc8cca' ||
    JSON.stringify(delivery.source.predecessor) !== JSON.stringify(templates.source.current) ||
    delivery.source.inverseEdits.length !== 3 ||
    !delivery.source.inverseEdits.every(edit => edit.after.length === 1 && edit.before.length === 0))
  throw Error('Supplier delivery exact route predecessor scope differs');

const exprRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-expr-template-route-predecessor-20261214.json'));
if (sha(exprRaw) !== '1f330bc0b6eff717340ac4a439f9d5f22bd38261015aec3e01bb4430c471933f')
  throw Error('Supplier expr template immutable route predecessor proof differs');
const expr = JSON.parse(exprRaw.toString('utf8'));
if (expr.schema !== 'supplier-expr-template-route-predecessor/v1' || expr.source.file !== file ||
    expr.predecessorFixture !== 'supplier-delivery-list-route-predecessor-20261214.json' ||
    JSON.stringify(expr.source.predecessor) !== JSON.stringify(delivery.source.current) ||
    expr.source.inverseEdits.length !== 2 ||
    !expr.source.inverseEdits.every(edit => edit.after.length === 1 && edit.before.length === 0))
  throw Error('Supplier expr template exact route predecessor scope differs');

const quickRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-category-quick-route-predecessor-20261214.json'));
if (sha(quickRaw) !== '7a8bd87940387705ff51445cd4898dbb50d13c0f934c3ed98bd6656582af7890')
  throw Error('Supplier category quick edit route proof differs');
const quick = JSON.parse(quickRaw.toString('utf8'));
if (quick.schema !== 'supplier-category-quick-route-predecessor/v1' || quick.source.file !== file ||
    quick.predecessorFixture !== 'supplier-expr-template-route-predecessor-20261214.json' ||
    JSON.stringify(quick.source.predecessor) !== JSON.stringify(expr.source.current) || quick.source.inverseEdits.length !== 2)
  throw Error('Supplier category quick edit route scope differs');

const refusalRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-refusal-route-predecessor-20261214.json'));
if (sha(refusalRaw) !== '7f225df8f219c8d914989f5d2f37c1d0ec3d000957320d0899c3ea793f288faa')
  throw Error('Supplier refusal immutable route predecessor proof differs');
const refusal = JSON.parse(refusalRaw.toString('utf8'));
if (refusal.schema !== 'supplier-refusal-route-predecessor/v1' || refusal.source.file !== file ||
    refusal.predecessorFixture !== 'supplier-category-quick-route-predecessor-20261214.json' ||
    JSON.stringify(refusal.source.predecessor) !== JSON.stringify(quick.source.current) || refusal.source.inverseEdits.length !== 4)
  throw Error('Supplier refusal route scope differs');

// Each stage admits exactly its own input image.
function projectSupplierRefusalRoutePredecessor(name, source) {
  return name === file ? restore(refusal.source, source) : source;
}
function projectSupplierQuickRoutePredecessor(name, source) {
  return name === file ? restore(quick.source, source) : source;
}
function projectSupplierExprRoutePredecessor(name, source) {
  return name === file ? restore(expr.source, source) : source;
}
function projectSupplierDeliveryRoutePredecessor(name, source) {
  return name === file ? restore(delivery.source, source) : source;
}
function projectSupplierTemplatesRoutePredecessor(name, source) {
  return name === file ? restore(templates.source, source) : source;
}
function projectSupplierCopyrightRoutePredecessor(name, source) {
  return name === file ? restore(copyright.source, source) : source;
}
function projectSupplierSheetInfoRoutePredecessor(name, source) {
  return name === file ? restore(sheet.source, source) : source;
}
function projectSupplierInvoiceRoutePredecessor(name, source) {
  return name === file ? restore(invoice.source, source) : source;
}
function projectSupplierMainRoute(name, source) {
  if (name !== file) return source;
  const quickSource = projectSupplierRefusalRoutePredecessor(name, source);
  const exprSource = projectSupplierQuickRoutePredecessor(name, quickSource);
  const deliverySource = projectSupplierExprRoutePredecessor(name, exprSource);
  return projectSupplierDeliveryRoutePredecessor(name, deliverySource);
}
function projectSupplierOwnedMetadataRoutePredecessor(name, source) {
  if (name !== file) return source;
  const templateSource = projectSupplierMainRoute(name, source);
  const copyrightSource = projectSupplierTemplatesRoutePredecessor(name, templateSource);
  const sheetSource = projectSupplierCopyrightRoutePredecessor(name, copyrightSource);
  const invoiceSource = projectSupplierSheetInfoRoutePredecessor(name, sheetSource);
  return restore(proof.source, projectSupplierInvoiceRoutePredecessor(name, invoiceSource));
}
function restore(row, source) {
  if (!same(source, row.current)) throw Error('Supplier metadata complete current source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let boundary = 0;
  for (const edit of row.inverseEdits) {
    if (!Number.isSafeInteger(edit.start) || edit.start < boundary || !Array.isArray(edit.after)
      || !Array.isArray(edit.before) || (!edit.after.length && !edit.before.length)
      || !edit.after.every(line => typeof line === 'string') || !edit.before.every(line => typeof line === 'string')
      || edit.start + edit.after.length > lines.length
      || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
      throw Error('Supplier metadata exact route inverse differs');
    boundary = edit.start + edit.after.length;
  }
  for (const edit of [...row.inverseEdits].reverse()) lines.splice(edit.start, edit.after.length, ...edit.before);
  const previous = lines.join('');
  if (!same(previous, row.predecessor)) throw Error('Supplier metadata complete predecessor differs');
  return previous;
}
module.exports = {
  projectSupplierMainRoute,
  projectSupplierRefusalRoutePredecessor,
  projectSupplierQuickRoutePredecessor,
  projectSupplierExprRoutePredecessor,
  projectSupplierDeliveryRoutePredecessor,
  projectSupplierOwnedMetadataRoutePredecessor, projectSupplierInvoiceRoutePredecessor,
  projectSupplierSheetInfoRoutePredecessor, projectSupplierCopyrightRoutePredecessor, projectSupplierTemplatesRoutePredecessor,
};
