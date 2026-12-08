'use strict';
// Test-only exact predecessor view for the type-only shared Hono environment.
// The application and current runtime tests never read historical images.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectSupplierOwnedMetadataRoutePredecessor } = require('./supplierOwnedMetadataRoutePredecessor.cjs');
const sha = source => createHash('sha256').update(source).digest('hex');
const blob = source => createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');
const whole = (source, image) => typeof source === 'string' && Buffer.byteLength(source) === image.bytes
  && sha(source) === image.sha256 && blob(source) === image.gitBlobSha1;
const raw = readFileSync(resolve(__dirname, '../fixtures/supplier-hono-env-source-binding-20261202.json'));
if (sha(raw) !== 'be8d17e844e05afbd3a7044c4dc866cfcf9c393fab8a83772e0c56f074c3bbe9')
  throw Error('Supplier Hono environment immutable proof differs');
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw));
const controllers = [
  'SupplierController', 'SupplierExportController', 'SupplierExtractApplicationController',
  'SupplierExtractApplicationMediaController', 'SupplierExtractMediaController', 'SupplierFinanceAccountsController',
  'SupplierManualRefundController', 'SupplierOfflinePaymentController', 'SupplierOrderDistributionController',
  'SupplierOrderTrackingController', 'SupplierProactiveRefundController', 'SupplierProductBatchController',
  'SupplierProductCatalogController', 'SupplierProductCategoryController', 'SupplierProductCopyController',
  'SupplierProductDetailReadController', 'SupplierProductLabelController', 'SupplierProductRecycleController',
  'SupplierProductReplyController', 'SupplierProductRuleController', 'SupplierProductShippingOptionsController',
  'SupplierProductVideoController', 'SupplierQueueController', 'SupplierUnpaidOrderEditController',
].map(name => `workers-ts/src/controllers/supplier/${name}.ts`);
const files = [
  ...controllers, 'workers-ts/src/routes/supplierapi.ts',
  'workers-ts/src/middleware/supplier-auth.ts', 'workers-ts/src/middleware/supplier-permission.ts',
];
if (proof.version !== 1 || proof.predecessorCommit !== '283d1bb18902c17c9ad430eadcf7247dd3e356cc'
    || !Array.isArray(proof.sources) || JSON.stringify(proof.sources.map(row => row.file)) !== JSON.stringify(files)
    || proof.newSource?.file !== 'workers-ts/src/http/AppHonoEnv.ts')
  throw Error('Supplier Hono environment proof scope differs');
const isSupplierHonoEnvSource = file => files.includes(file);
function projectSupplierHonoEnvPredecessor(file, source) {
  const row = proof.sources.find(item => item.file === file);
  if (!row) return source;
  source = projectSupplierOwnedMetadataRoutePredecessor(file, source);
  if (!whole(source, row.current)) throw Error('Supplier Hono environment complete current source differs');
  if (!Array.isArray(row.inverseEdits) || !row.inverseEdits.length)
    throw Error('Supplier Hono environment exact inverse differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let boundary = 0;
  for (const edit of row.inverseEdits) {
    if (!Number.isSafeInteger(edit.start) || edit.start < boundary || !Array.isArray(edit.after)
        || !Array.isArray(edit.before) || !edit.after.length && !edit.before.length
        || edit.start + edit.after.length > lines.length
        || !edit.after.every(line => typeof line === 'string') || !edit.before.every(line => typeof line === 'string')
        || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
      throw Error('Supplier Hono environment exact inverse differs');
    boundary = edit.start + edit.after.length;
  }
  for (const edit of [...row.inverseEdits].reverse()) lines.splice(edit.start, edit.after.length, ...edit.before);
  const previous = lines.join('');
  if (!whole(previous, row.predecessor)) throw Error('Supplier Hono environment complete predecessor differs');
  return previous;
}
module.exports = { isSupplierHonoEnvSource, projectSupplierHonoEnvPredecessor };
