'use strict';

// Historical views of the explicitly approved dependency patch only. Runtime
// dependency loading and the live audit gate always use the physical files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { isMinimatchPatchSource, projectMinimatchPatchPredecessor } = require('./minimatch-patch-source-continuity.cjs');
const hash = source => createHash('sha256').update(source).digest('hex');
const raw = readFileSync(resolve(__dirname, '../../../workers-ts/test/fixtures/terser-ws-source-continuity-20261201.json'));
if (hash(raw) !== '4d8ef66cea71e484ac8d9821a0f3b553b6400b9c00466a7d859144c37cd25f32') throw Error('Approved dependency immutable proof differs');
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw));
const files = [
  'workers-ts/package.json', 'workers-ts/package-lock.json',
  'view/uniapp-ts/package-lock.json',
  'view/uniapp-ts/scripts/d3-advisory-gate.baseline.json',
  'view/uniapp-ts/scripts/d3-advisory-gate.test.cjs',
  'workers-ts/test/public-product-estimate-source-continuity.test.ts',
];
if (proof.schema !== 'terser-ws-source-continuity/v1'
  || proof.predecessorCommit !== '10206628d6431c100604e37430f22cd12259aaf3'
  || JSON.stringify(proof.sources.map(row => row.file)) !== JSON.stringify(files))
  throw Error('Approved dependency proof scope differs');

function projectD301TerserWsPredecessor(file, source) {
  const row = proof.sources.find(item => item.file === file);
  if (!row) return source;
  if (typeof source !== 'string' || Buffer.byteLength(source) !== row.current.bytes || hash(source) !== row.current.sha256)
    throw Error('Approved dependency complete current source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let boundary = 0;
  for (const edit of row.inverseEdits) {
    if (!Number.isSafeInteger(edit.start) || edit.start < boundary || edit.start + edit.after.length > lines.length
      || !edit.after.length && !edit.before.length
      || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
      throw Error('Approved dependency exact inverse differs');
    boundary = edit.start + edit.after.length;
  }
  for (const edit of [...row.inverseEdits].reverse()) lines.splice(edit.start, edit.after.length, ...edit.before);
  const previous = lines.join('');
  if (Buffer.byteLength(previous) !== row.predecessor.bytes || hash(previous) !== row.predecessor.sha256)
    throw Error('Approved dependency complete predecessor differs');
  return previous;
}

// Historical callers keep the same entry point and peel the newest approved
// patch before invoking the untouched D301 inverse. Neither is runtime I/O.
const { projectReleaseDependencyPredecessor } = require('../../../workers-ts/test/helpers/releaseDependencyHistoricalInput.cjs');
function projectTerserWsPredecessor(file, source) {
  if (file === 'workers-ts/package.json' || file === 'workers-ts/package-lock.json')
    source = projectReleaseDependencyPredecessor(file, source);
  return projectD301TerserWsPredecessor(file, projectMinimatchPatchPredecessor(file, source));
}

module.exports = { projectTerserWsPredecessor, projectD301TerserWsPredecessor,
  isMinimatchPatchSource, projectMinimatchPatchPredecessor };
