'use strict';
// Exact historical views of this source-eligibility patch. Runtime services
// and their behavior tests use physical code and current database observations.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectProductCommunityCompilerBudgetHistoricalInput } = require('./productCommunityCompilerBudgetHistoricalInput.cjs');
const { isSupplierHonoEnvSource, projectSupplierHonoEnvPredecessor } = require('./supplierHonoEnvSourceBinding.cjs');
const { projectSeckillDefaultPersonalDataPredecessor } = require('./seckillDefaultPersonalDataSourceBinding.cjs');
const { projectSeckillControllerEnvironmentPredecessor } = require('./seckillControllerEnvironmentSourceBinding.cjs');
const { projectSeckillPersonalizationPredecessor } = require('./seckillPersonalizationSourceBinding.cjs');
const { projectAdmZipProviderIdentityPredecessor } = require('./admZipProviderIdentityHistoricalInput.cjs');
const sha = source => createHash('sha256').update(source).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/seckill-visibility-source-binding-20261201.json'));
if (sha(raw) !== '3dcac38bdf00642c1d1f59ef9700501a9cb0b7c1e9dc46ab1dc26af0b85a92cd') throw Error('Seckill visibility immutable proof differs');
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw));
const files = [
  'workers-ts/src/services/activity/ActivityService.ts',
  'workers-ts/src/controllers/api/v1/UserActivityController.ts',
  'workers-ts/src/services/activity/SeckillSkuCatalogService.ts',
  'workers-ts/test/seckill-sku-catalog-postgres.test.ts',
  'workers-ts/test/public-product-estimate-source-continuity.test.ts',
  'workers-ts/test/bargain-detail-source-binding.test.ts',
  'view/uniapp-ts/scripts/terser-ws-source-continuity.test.cjs',
];
if (proof.version !== 1 || proof.baseCommit !== '416921f484e6799fae323e7c3e9334d76dff8eb1'
  || JSON.stringify(proof.sources.map(row => row.file)) !== JSON.stringify(files))
  throw Error('Seckill visibility proof scope differs');
// Compatibility entry point of the existing successor historical readport.
// Sibling supplier sources have their own pinned proof, separate from the seven
// seckill visibility rows above; this selector admits only those exact paths.
const isSeckillVisibilitySource = file => files.includes(file) || isSupplierHonoEnvSource(file);
function projectSeckillVisibilityPredecessor(file, source) {
  // Only the changed dated Terser/Ws test enters through this older source proof.
  if (file === 'view/uniapp-ts/scripts/terser-ws-source-continuity.test.cjs')
    source = projectAdmZipProviderIdentityPredecessor(file, source);
  // The product-detail runner enters via this older public-product readport.
  if (file === 'view/uniapp-ts/scripts/product-detail-design-runtime.test.cjs')
    source = projectProductCommunityCompilerBudgetHistoricalInput(file, source);
  source = projectSupplierHonoEnvPredecessor(file, source);
  source = projectSeckillDefaultPersonalDataPredecessor(file, source);
  source = projectSeckillControllerEnvironmentPredecessor(file, source);
  source = projectSeckillPersonalizationPredecessor(file, source);
  const row = proof.sources.find(item => item.file === file);
  if (!row) return source;
  if (typeof source !== 'string' || Buffer.byteLength(source) !== row.current.bytes || sha(source) !== row.current.sha256)
    throw Error('Seckill visibility complete current source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let boundary = 0;
  for (const edit of row.inverseEdits) {
    if (!Number.isSafeInteger(edit.start) || edit.start < boundary || edit.start + edit.after.length > lines.length
      || !edit.after.length && !edit.before.length
      || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
      throw Error('Seckill visibility exact inverse differs');
    boundary = edit.start + edit.after.length;
  }
  for (const edit of [...row.inverseEdits].reverse()) lines.splice(edit.start, edit.after.length, ...edit.before);
  const previous = lines.join('');
  if (Buffer.byteLength(previous) !== row.predecessor.bytes || sha(previous) !== row.predecessor.sha256)
    throw Error('Seckill visibility complete predecessor differs');
  return previous;
}
module.exports = { isSeckillVisibilitySource, projectSeckillVisibilityPredecessor };
