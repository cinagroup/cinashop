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

// Each stage admits exactly its own input image.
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
function projectSupplierOwnedMetadataRoutePredecessor(name, source) {
  if (name !== file) return source;
  const copyrightSource = projectSupplierTemplatesRoutePredecessor(name, source);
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
  projectSupplierOwnedMetadataRoutePredecessor, projectSupplierInvoiceRoutePredecessor,
  projectSupplierSheetInfoRoutePredecessor, projectSupplierCopyrightRoutePredecessor, projectSupplierTemplatesRoutePredecessor,
};
