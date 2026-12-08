'use strict';
// Exact D311 historical input only. The live package graph, audits and runtime
// continue to read the physical, reviewed dependency files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const blob = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const decode = bytes => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const raw = readFileSync(resolve(__dirname, '../../../workers-ts/test/fixtures/cross-spawn-compat-source-continuity-20261208.json'));
if (hash(raw) !== 'd03b93b923f550b267d4bb514c8f37801c68c26a4c83a844b25ed3acd14dd262') throw Error('Approved D311 compatibility immutable proof differs');
const proof = JSON.parse(decode(raw));
const files = [
  'view/common/language-core-minimatch.test.mjs',
  'view/uniapp-ts/package-lock.json',
  'view/uniapp-ts/package.json',
  'view/uniapp-ts/scripts/d3-advisory-gate.baseline.json',
  'view/uniapp-ts/scripts/d3-advisory-gate.test.cjs',
  'view/uniapp-ts/scripts/minimatch-consumer-boundary.test.cjs',
  'view/uniapp-ts/scripts/minimatch-patch-source-continuity.cjs',
  'view/uniapp-ts/scripts/minimatch-patch-source-continuity.test.cjs',
  'view/uniapp-ts/scripts/uni-runtime-ci-partition.cjs',
  'view/uniapp-ts/scripts/uni-runtime-ci-partition.json',
  'workers-ts/test/legacy-news-list-theme-host-correction-source.test.ts',
];
if (proof.schema !== 'cross-spawn-compat-source-continuity/v1'
  || proof.predecessorCommit !== '9237cba9c7f74426abfabfa538e58af36e88dac6'
  || proof.predecessorTree !== 'd5710f25648ccf082738b5fb5b63967270bc7ab1'
  || JSON.stringify(proof.sources.map(row => row.file)) !== JSON.stringify(files))
  throw Error('Approved D311 compatibility proof scope differs');
const isCrossSpawnCompatibilitySource = file => files.includes(file);
const whole = (bytes, image) => bytes.length === image.bytes && hash(bytes) === image.sha256 && blob(bytes) === image.gitBlobSha1;
function canonicalBase64(value) {
  if (typeof value !== 'string') throw Error('Approved D311 compatibility exact inverse differs');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value) throw Error('Approved D311 compatibility exact inverse differs');
  return bytes;
}
function projectCrossSpawnCompatibilityPredecessor(file, source) {
  const row = proof.sources.find(item => item.file === file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Approved D311 compatibility complete current source differs');
  const bytes = Buffer.from(source, 'utf8');
  if (!whole(bytes, row.current)) throw Error('Approved D311 compatibility complete current source differs');
  const chunks = [];
  let boundary = 0, priorOffset = -1;
  for (const edit of row.inverseEdits) {
    const after = canonicalBase64(edit.afterBase64), before = canonicalBase64(edit.beforeBase64);
    const offset = edit.offset;
    if (!Number.isSafeInteger(offset) || offset <= priorOffset || offset < boundary || offset + after.length > bytes.length
      || (!after.length && !before.length) || !bytes.subarray(offset, offset + after.length).equals(after))
      throw Error('Approved D311 compatibility exact inverse differs');
    chunks.push(bytes.subarray(boundary, offset), before);
    boundary = offset + after.length; priorOffset = offset;
  }
  chunks.push(bytes.subarray(boundary));
  const previous = Buffer.concat(chunks);
  if (!whole(previous, row.predecessor)) throw Error('Approved D311 compatibility complete predecessor differs');
  return decode(previous);
}
module.exports = { isCrossSpawnCompatibilitySource, projectCrossSpawnCompatibilityPredecessor };
