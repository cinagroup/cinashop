'use strict';
// Exact D310 historical input only. The live package graph, audits and runtime
// continue to read the physical, reviewed dependency files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { isCrossSpawnCompatibilitySource, projectCrossSpawnCompatibilityPredecessor } = require('./cross-spawn-compat-source-continuity.cjs');
const { projectLegacyBrowserEntryHistoricalInput } = require('../../../workers-ts/test/helpers/legacyBrowserEntryHistoricalInput.cjs');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const blob = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const decode = bytes => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const raw = readFileSync(resolve(__dirname, '../../../workers-ts/test/fixtures/minimatch-patch-source-continuity-20261208.json'));
if (hash(raw) !== '7743dc696bd4bcb29d47647c246450950101bec662c6762bdeb49116191d6a63') throw Error('Approved minimatch immutable proof differs');
const proof = JSON.parse(decode(raw));
const files = [
  'view/common/language-core-minimatch.test.mjs',
  'view/kefu-ts/package-lock.json',
  'view/kefu-ts/package.json',
  'view/pc-ts/package-lock.json',
  'view/pc-ts/package.json',
  'view/uniapp-ts/package-lock.json',
  'view/uniapp-ts/package.json',
  'view/uniapp-ts/scripts/d3-advisory-gate.baseline.json',
  'view/uniapp-ts/scripts/d3-advisory-gate.test.cjs',
  'view/uniapp-ts/scripts/minimatch-consumer-boundary.test.cjs',
  'view/uniapp-ts/scripts/terser-ws-source-continuity.cjs',
  'view/uniapp-ts/scripts/uni-runtime-ci-partition.cjs',
  'view/uniapp-ts/scripts/uni-runtime-ci-partition.json',
  'workers-ts/test/admin-read-legacy-entry-source-continuity.test.ts',
  'workers-ts/test/helpers/adminReadLegacyEntryHistoricalInput.cjs',
  'workers-ts/test/helpers/approvedDependencySourceBinding.ts',
  'workers-ts/test/helpers/currentProviderReaderSourceBinding.ts',
  'workers-ts/test/helpers/currentProviderTransportSourceContinuity.ts',
  'workers-ts/test/helpers/rechargeRefundSourceContinuity.ts',
  'workers-ts/test/legacy-news-list-theme-host-correction-source.test.ts',
  'workers-ts/test/pc-projection-author-historical-inputs.test.ts',
  'workers-ts/test/post-merge-source-binding.test.ts',
];
if (proof.schema !== 'minimatch-patch-source-continuity/v1'
  || proof.predecessorCommit !== '11e0d7e0ffd09608a319a2e299eb7611bd0d57cc'
  || proof.predecessorTree !== 'ac35b6d0fe9fc69ead455201e63cb32905b1fbcc'
  || JSON.stringify(proof.sources.map(row => row.file)) !== JSON.stringify(files))
  throw Error('Approved minimatch proof scope differs');
const isMinimatchPatchSource = file => files.includes(file) || isCrossSpawnCompatibilitySource(file);
const whole = (bytes, image) => bytes.length === image.bytes && hash(bytes) === image.sha256 && blob(bytes) === image.gitBlobSha1;
function canonicalBase64(value) {
  if (typeof value !== 'string') throw Error('Approved minimatch exact inverse differs');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value) throw Error('Approved minimatch exact inverse differs');
  return bytes;
}
function projectD310MinimatchPatchPredecessor(file, source) {
  const row = proof.sources.find(item => item.file === file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Approved minimatch complete current source differs');
  const bytes = Buffer.from(source, 'utf8');
  if (!whole(bytes, row.current)) throw Error('Approved minimatch complete current source differs');
  const chunks = [];
  let boundary = 0, priorOffset = -1;
  for (const edit of row.inverseEdits) {
    const after = canonicalBase64(edit.afterBase64), before = canonicalBase64(edit.beforeBase64);
    const offset = edit.offset;
    if (!Number.isSafeInteger(offset) || offset <= priorOffset || offset < boundary || offset + after.length > bytes.length
      || (!after.length && !before.length) || !bytes.subarray(offset, offset + after.length).equals(after))
      throw Error('Approved minimatch exact inverse differs');
    chunks.push(bytes.subarray(boundary, offset), before);
    boundary = offset + after.length; priorOffset = offset;
  }
  chunks.push(bytes.subarray(boundary));
  const previous = Buffer.concat(chunks);
  if (!whole(previous, row.predecessor)) throw Error('Approved minimatch complete predecessor differs');
  return decode(previous);
}
// D310's exact leaf above remains a dated image. Only the existing dependency
// historical selection first admits D313's exact changed reader/test sources,
// then the unchanged D311 dependency/compatibility successor.
function projectMinimatchPatchPredecessor(file, source) {
  const current = isMinimatchPatchSource(file) ? projectLegacyBrowserEntryHistoricalInput(file, source) : source;
  return projectD310MinimatchPatchPredecessor(file, projectCrossSpawnCompatibilityPredecessor(file, current));
}
module.exports = { isMinimatchPatchSource, projectMinimatchPatchPredecessor, projectD310MinimatchPatchPredecessor };
