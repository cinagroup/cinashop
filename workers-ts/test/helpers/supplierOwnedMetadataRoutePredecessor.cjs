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

const waybillRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-waybill-route-predecessor-20261213.json'));
if (sha(waybillRaw) !== '689ecfead6eae83a4b86df3a6b5e67dca9dd3f7a1d99ecc842df461eddd3f100')
  throw Error('Supplier waybill immutable route predecessor proof differs');
const waybill = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(waybillRaw));
if (waybill.schema !== 'supplier-waybill-route-predecessor/v1' || waybill.source.file !== file ||
    waybill.predecessorCommit !== 'b9fd7ba9169addd4641d087dbda2c824fe51c923' ||
    waybill.predecessorTree !== '62523ff7d9d84fd11aed4978eba7457141e265f4' ||
    JSON.stringify(waybill.source.predecessor) !== JSON.stringify(invoice.source.current) ||
    waybill.source.inverseEdits.length !== 3)
  throw Error('Supplier waybill exact route predecessor scope differs');

const refusalRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-refusal-route-predecessor-20261214.json'));
if (sha(refusalRaw) !== '1772033583d06484ec98cf061a0bb2f094aa1131ed8dab004f40c7be18bedb14')
  throw Error('Supplier refusal immutable route predecessor proof differs');
const refusal = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(refusalRaw));
if (refusal.schema !== 'supplier-refusal-route-predecessor/v1' || refusal.source.file !== file ||
    refusal.predecessorCommit !== 'b8eb3ff3dbb78d36027b7aa1fb32b6a20c3a391d' ||
    refusal.predecessorTree !== '71081ffffd5e81c34b54dcff05338584a19b7322' ||
    JSON.stringify(refusal.source.predecessor) !== JSON.stringify(waybill.source.current) ||
    refusal.source.inverseEdits.length !== 3)
  throw Error('Supplier refusal exact route predecessor scope differs');

const copyrightRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-copyright-route-predecessor-20261214.json'));
if (sha(copyrightRaw) !== '2a571cdd109b2f28c27877f2d490974c547853c349b3d84c96e3e0faca76af55')
  throw Error('Supplier copyright immutable route predecessor proof differs');
const copyright = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(copyrightRaw));
if (copyright.schema !== 'supplier-copyright-route-predecessor/v1' || copyright.source.file !== file ||
    copyright.predecessorCommit !== 'c2eceed526250a50348fa503a5703c99e206ad1a' ||
    copyright.predecessorTree !== '0a216acfa166c2f67f2fc4cb013de55e72a18b87' ||
    JSON.stringify(copyright.source.predecessor) !== JSON.stringify(refusal.source.current) ||
    copyright.source.inverseEdits.length !== 3)
  throw Error('Supplier copyright exact route predecessor scope differs');

const fulfillmentRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-fulfillment-route-predecessor-20261215.json'));
if (sha(fulfillmentRaw) !== '674111eed0ab56ebf5a2e0c24f21d141404b545e0f5f90e8eb520c88eafea909')
  throw Error('Supplier fulfillment immutable route predecessor proof differs');
const fulfillment = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fulfillmentRaw));
if (fulfillment.schema !== 'supplier-fulfillment-route-predecessor/v1' || fulfillment.source.file !== file ||
    fulfillment.predecessorCommit !== '54e8fd8b113071216e091402670c86b30d093473' ||
    fulfillment.predecessorTree !== 'd63754684b4408917e8a50e46f21ff3f11a61b23' ||
    JSON.stringify(fulfillment.source.predecessor) !== JSON.stringify(copyright.source.current) ||
    fulfillment.source.inverseEdits.length !== 3)
  throw Error('Supplier fulfillment exact route predecessor scope differs');

const receiptRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-receipt-route-predecessor-20261219.json'));
if (sha(receiptRaw) !== 'ae0be447ed34c9afe8ab2ce66b6f31082f72417e9f881d900bc4bbdd7b131b5e')
  throw Error('Supplier receipt immutable route predecessor proof differs');
const receipt = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(receiptRaw));
if (receipt.schema !== 'supplier-receipt-route-predecessor/v1' || receipt.source.file !== file ||
    receipt.predecessorCommit !== '56be69480d0758cf0618f1f9a7d5ec6340e43e28' ||
    receipt.predecessorTree !== '64aa02a9c40d3aa8505fccb44f91be651b3e229d' ||
    JSON.stringify(receipt.source.predecessor) !== JSON.stringify(fulfillment.source.current) ||
    receipt.source.inverseEdits.length !== 3)
  throw Error('Supplier receipt exact route predecessor scope differs');

function projectSupplierReceiptRoutePredecessor(name, source) {
  return name === file ? restore(receipt.source, projectSupplierIssuedLabelRoutePredecessor(name, source)) : source;
}

const issuedRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-issued-label-route-predecessor-20261219.json'));
if (sha(issuedRaw) !== 'a98549ba0a24be193434258fe4834a4fb661d14385f5149a6b43f9da64820844')
  throw Error('Supplier issued immutable route predecessor proof differs');
const issued = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(issuedRaw));
if (issued.schema !== 'supplier-issued-label-route-predecessor/v1' || issued.source.file !== file ||
    issued.predecessorCommit !== '2c0fb734723fee3fefc383038c2fde05c0517113' ||
    issued.predecessorTree !== '901bdcdd177fa809de4f7e264067c47d4467248c' ||
    JSON.stringify(issued.source.predecessor) !== JSON.stringify(receipt.source.current) ||
    issued.source.inverseEdits.length !== 2)
  throw Error('Supplier issued exact route predecessor scope differs');

function projectSupplierIssuedLabelRoutePredecessor(name, source) {
  return name === file ? restore(issued.source, projectSupplierCustomerRoutePredecessor(name, source)) : source;
}

const customerRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-customer-route-predecessor-20261219.json'));
if (sha(customerRaw) !== '273bca0d7a23afc69926138f0ac598c32146cf8de66dbd6dc0024e92d825efaf')
  throw Error('Supplier customer immutable route predecessor proof differs');
const customer = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(customerRaw));
if (customer.schema !== 'supplier-customer-route-predecessor/v1' || customer.source.file !== file ||
    customer.predecessorCommit !== 'e3a7249d689c53f71387ccb7c8af9c37cad516e9' ||
    customer.predecessorTree !== 'c0d3efee70d5259a9bf67d65039bb9cbd280f47d' ||
    JSON.stringify(customer.source.predecessor) !== JSON.stringify(issued.source.current) ||
    customer.source.inverseEdits.length !== 3)
  throw Error('Supplier customer exact route predecessor scope differs');

const processingRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-invoice-process-route-predecessor-20261219.json'));
if (sha(processingRaw) !== 'a902fb807b01b16f25e4f6ba9e22d7737e27689392a533f803f7f5a9fc826375')
  throw Error('Supplier invoice processing immutable route predecessor proof differs');
const processing = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(processingRaw));
if (processing.schema !== 'supplier-invoice-process-route-predecessor/v1' || processing.source.file !== file ||
    processing.predecessorCommit !== '453df697a0ef42ee103bec3883c9e6cbe5164062' ||
    processing.predecessorTree !== '1632f0735a644d4222244f50e90929760a3e20bc' ||
    JSON.stringify(processing.source.predecessor) !== JSON.stringify(customer.source.current) ||
    processing.source.inverseEdits.length !== 3)
  throw Error('Supplier invoice processing exact route predecessor scope differs');

const referralRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-referral-route-predecessor-20261219.json'));
if (sha(referralRaw) !== '1da434c054baeec7fdb37166f6a4f82bf1dab23e56e964fd5918903900689e00')
  throw Error('Supplier referral immutable route predecessor proof differs');
const referral = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(referralRaw));
if (referral.schema !== 'supplier-referral-route-predecessor/v1' || referral.source.file !== file ||
    referral.predecessorCommit !== '16882c4068909bd2a5c2d49099dbaee07a6553ae' ||
    referral.predecessorTree !== '24689db59a705460d0476bfb3dbc014d6a8992cd' ||
    JSON.stringify(referral.source.predecessor) !== JSON.stringify(processing.source.current) ||
    referral.source.inverseEdits.length !== 1)
  throw Error('Supplier referral exact route predecessor scope differs');

const manualRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-manual-dispatch-route-predecessor-20261219.json'));
if (sha(manualRaw) !== 'c8be61f3e5576ca2cb09b8228b21b1da4b6505a7c8d84ff0f679ff09ee11115d')
  throw Error('Supplier manual dispatch route proof differs');
const manual = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(manualRaw));
if (manual.schema !== 'supplier-manual-dispatch-route-predecessor/v1' || manual.source.file !== file ||
    manual.predecessorCommit !== '52381a7399a9bf31870425e3aa559ee7deb8a2a0' ||
    manual.predecessorTree !== '6df1ed87226f01cce223416836219c7582dd1d4b' ||
    JSON.stringify(manual.source.predecessor) !== JSON.stringify(referral.source.current) ||
    manual.source.inverseEdits.length !== 3)
  throw Error('Supplier manual dispatch predecessor scope differs');

const integralRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-integral-refund-route-predecessor-20261219.json'));
if (sha(integralRaw) !== '302526d544946b977390f28f0194fc88dc3608b145e5db89c3d0a2e932af9b11') throw Error('Supplier integral refund proof differs');
const integral = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(integralRaw));
if (integral.schema !== 'supplier-integral-refund-route-predecessor/v1' || integral.source.file !== file ||
    integral.predecessorCommit !== 'abd475c44b8262d9c35afbbb2f97395c1fb7d98c' ||
    integral.predecessorTree !== 'a6a5cdc49aca41f48f4732fe77c8052cc4218c52' ||
    JSON.stringify(integral.source.predecessor) !== JSON.stringify(manual.source.current) ||
    integral.source.inverseEdits.length !== 3)
  throw Error('Supplier integral refund predecessor scope differs');

const archiveRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-order-archive-route-predecessor-20261219.json'));
if (sha(archiveRaw) !== '76ca8618b01f1649bc5e482e9bf4e389133c0416daf4649e988ce299d3202f27') throw Error('Supplier order archive proof differs');
const archive = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(archiveRaw));
if (archive.schema !== 'supplier-order-archive-route-predecessor/v1' || archive.source.file !== file ||
    archive.predecessorCommit !== '1a81f7cc6a08e6516dff159c716248892656439b' ||
    archive.predecessorTree !== '96cf94d4634fca98e00e87983a82b6483535be80' ||
    JSON.stringify(archive.source.predecessor) !== JSON.stringify(integral.source.current) ||
    archive.controller.file !== 'workers-ts/src/controllers/supplier/SupplierController.ts' ||
    archive.controller.predecessor.sha256 !== '790354d0db36c774a80096d744d1035ecafdb469c35b7ea542fe9f0d1e720305' ||
    archive.controller.inverseEdits.length !== 2 || archive.source.inverseEdits.length !== 3)
  throw Error('Supplier order archive predecessor scope differs');

const videoRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-video-grant-route-predecessor-20261219.json'));
if (sha(videoRaw) !== '4a8011d4cf3b05f10922335f7e95448119b5249bd784d894717c1ec12cd65c1d') throw Error('Supplier video grant proof differs');
const video = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(videoRaw));
if (video.schema !== 'supplier-video-grant-route-predecessor/v1' || video.source.file !== file ||
    video.predecessorCommit !== 'a54bdc01338f170b1ccbdcc6aef1d21b3cce7512' ||
    video.predecessorTree !== '738cdbea45212f16cb38d75df8e57d1cb643dcea' ||
    JSON.stringify(video.source.predecessor) !== JSON.stringify(archive.source.current) ||
    video.controller.file !== 'workers-ts/src/controllers/supplier/SupplierProductVideoController.ts' ||
    video.controller.predecessor.sha256 !== '1507cf56d6cfa7a0d2e7f3f2d2160f5a577496e7b41e6a322d453c92e97e067a' ||
    video.controller.inverseEdits.length !== 6 || video.source.inverseEdits.length !== 3)
  throw Error('Supplier video grant predecessor scope differs');

const visitsRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-visit-route-predecessor-20261219.json'));
if (sha(visitsRaw) !== 'bce35e5c8503bf77ba5b7632e86ae1d390d03ff52f176fe030febd127885aa06') throw Error('Supplier visit proof differs');
const visits = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(visitsRaw));
if (visits.schema !== 'supplier-visit-route-predecessor/v1' || visits.source.file !== file ||
    visits.predecessorCommit !== 'd99fee4af7e5421feed26c1a31ce67d0bffeecce' ||
    visits.predecessorTree !== '9ce6b97f01d5d250a97c2ff2a6303f2de957e16e' ||
    JSON.stringify(visits.source.predecessor) !== JSON.stringify(video.source.current) ||
    visits.source.inverseEdits.length !== 1) throw Error('Supplier visit predecessor scope differs');
const captchaRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-login-captcha-route-predecessor-20261219.json'));
if (sha(captchaRaw) !== '2e0e3533cf08f48e0c6a63d6582e572c799119bd9150a0c92925737c9b393ad0') throw Error('Supplier login proof differs');
const captcha = JSON.parse(new TextDecoder('utf-8', {fatal:true,ignoreBOM:true}).decode(captchaRaw));
if (captcha.schema !== 'supplier-login-captcha-route-predecessor/v1' || captcha.source.file !== file ||
    captcha.predecessorCommit !== '9bafc1a858300dafbbfe2e850c57e54ba6850c81' ||
    captcha.predecessorTree !== '06930dabdf17e9f8b3ad9477213aadbcaa473e41' ||
    JSON.stringify(captcha.source.predecessor) !== JSON.stringify(visits.source.current) ||
    captcha.controller.file !== archive.controller.file ||
    JSON.stringify(captcha.controller.predecessor) !== JSON.stringify(archive.controller.current) ||
    captcha.controller.inverseEdits.length !== 2 || captcha.source.inverseEdits.length !== 4)
  throw Error('Supplier login predecessor scope differs');
const targetRaw = readFileSync(resolve(__dirname, '../fixtures/supplier-login-target-predecessor-20261220.json'));
if (sha(targetRaw) !== '1a1913359a8050012ec108a82f4e54bb62c01c83cfa62e7b1df0b9a427f83520') throw Error('Supplier login target proof differs');
const targetLogin = JSON.parse(new TextDecoder('utf-8', {fatal:true,ignoreBOM:true}).decode(targetRaw));
if (targetLogin.schema !== 'supplier-login-target-predecessor/v1' || targetLogin.source.file !== captcha.controller.file ||
    targetLogin.predecessorCommit !== 'ba4ccc0b7587e689214fea3a8fa8f620d2dbeb81' ||
    targetLogin.predecessorTree !== '79fcfaa78715b57b06e6fd6e5ad841d7fae3ab41' ||
    JSON.stringify(targetLogin.source.predecessor) !== JSON.stringify(captcha.controller.current) ||
    targetLogin.source.inverseEdits.length !== 1) throw Error('Supplier target predecessor scope differs');
function projectSupplierLoginPredecessor(name, source) {
  if (name === captcha.controller.file) return restore(captcha.controller, restore(targetLogin.source, source));
  if (name !== file) return source;
  const prior = restore({
    current:{bytes:32442,sha256:'26ba9bbec64de132dc76da75594a9aeb05a9230aae86f807c975977c644162b4',
      gitBlobSha1:'67a3346decc2fff309d8878fced9766cdcf1dd12'},
    predecessor:captcha.source.current,
    inverseEdits:[{start:60,before:[],after:["supplierapiRoutes.get('/captcha_store', exactSupplierRead, SupplierLoginCaptcha.imageCode);\n"]}],
  },source);
  return restore(captcha.source, prior);
}
function projectSupplierVisitPredecessor(name, source) {
  return name === file ? restore(visits.source, projectSupplierLoginPredecessor(name, source)) : source;
}
function projectSupplierVideoPredecessor(name, source) {
  if (name === video.controller.file) return restore(video.controller, source);
  return name === file ? restore(video.source, projectSupplierVisitPredecessor(name, source)) : source;
}
function projectSupplierOrderArchivePredecessor(name, source) {
  return name === file ? restore(archive.source, projectSupplierVideoPredecessor(name, source)) : source;
}
function projectSupplierIntegralRefundPredecessor(name, source) {
  return name === file ? restore(integral.source, projectSupplierOrderArchivePredecessor(name, source)) : source;
}
function projectSupplierManualDispatchPredecessor(name, source) {
  return name === file ? restore(manual.source, projectSupplierIntegralRefundPredecessor(name, source)) : source;
}
function projectSupplierReferralRoutePredecessor(name, source) {
  return name === file ? restore(referral.source, projectSupplierManualDispatchPredecessor(name, source)) : source;
}
function projectSupplierInvoiceProcessRoutePredecessor(name, source) {
  return name === file ? restore(processing.source, projectSupplierReferralRoutePredecessor(name, source)) : source;
}
function projectSupplierCustomerRoutePredecessor(name, source) {
  return name === file ? restore(customer.source, projectSupplierInvoiceProcessRoutePredecessor(name, source)) : source;
}

// Each stage accepts only its own complete input image. No intermediate
// router can stand in for the physical source.
function projectSupplierFulfillmentRoutePredecessor(name, source) {
  return name === file ? restore(fulfillment.source, projectSupplierReceiptRoutePredecessor(name, source)) : source;
}
function projectSupplierCopyrightRoutePredecessor(name, source) {
  return name === file ? restore(copyright.source, projectSupplierFulfillmentRoutePredecessor(name, source)) : source;
}
function projectSupplierRefusalRoutePredecessor(name, source) {
  return name === file ? restore(refusal.source, projectSupplierCopyrightRoutePredecessor(name, source)) : source;
}
function projectSupplierWaybillRoutePredecessor(name, source) {
  return name === file ? restore(waybill.source, projectSupplierRefusalRoutePredecessor(name, source)) : source;
}
function projectSupplierInvoiceRoutePredecessor(name, source) {
  return name === file ? restore(invoice.source, projectSupplierWaybillRoutePredecessor(name, source)) : source;
}
function projectSupplierOwnedMetadataRoutePredecessor(name, source) {
  if (name === video.controller.file) return projectSupplierVideoPredecessor(name, source);
  if (name === archive.controller.file) return restore(archive.controller, projectSupplierLoginPredecessor(name, source));
  if (name !== file) return source;
  return restore(proof.source, projectSupplierInvoiceRoutePredecessor(name, source));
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
module.exports = { projectSupplierLoginPredecessor, projectSupplierVisitPredecessor, projectSupplierVideoPredecessor, projectSupplierOrderArchivePredecessor, projectSupplierIntegralRefundPredecessor, projectSupplierManualDispatchPredecessor, projectSupplierReferralRoutePredecessor, projectSupplierInvoiceProcessRoutePredecessor, projectSupplierCustomerRoutePredecessor, projectSupplierIssuedLabelRoutePredecessor, projectSupplierReceiptRoutePredecessor, projectSupplierFulfillmentRoutePredecessor, projectSupplierOwnedMetadataRoutePredecessor, projectSupplierInvoiceRoutePredecessor, projectSupplierWaybillRoutePredecessor, projectSupplierRefusalRoutePredecessor, projectSupplierCopyrightRoutePredecessor };
