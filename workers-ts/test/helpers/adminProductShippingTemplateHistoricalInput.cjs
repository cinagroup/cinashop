'use strict';

const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { TextDecoder } = require('node:util');

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const blob = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const decode = (bytes) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-product-shipping-template-predecessor-20261211.json'));
if (sha(raw) !== 'd2572b8d3fead1f2bfd686e044415e25776ad61852cce1de7947383c332be72b') {
  throw Error('Freight template historical proof differs');
}
const proof = JSON.parse(decode(raw));
const paths = [
  'workers-ts/src/routes/adminapi.ts',
  'workers-ts/test/admin-cms-user-read-admin-audit.test.ts',
  'workers-ts/test/admin-staff-source-binding.test.ts',
  'workers-ts/test/admin-store-source-binding.test.ts',
  'workers-ts/test/message-center-source-binding.test.ts',
  'workers-ts/test/reviewed-route-tail-source-binding.test.ts',
];
if (proof.schema !== 'admin-product-shipping-template-predecessor/v1'
  || proof.predecessorCommit !== 'be40d20224635b7619c838cf4a09542664482cad'
  || proof.predecessorTree !== 'a1e8170515c39f2a9fd4324b84b7fbf4fa88112d'
  || JSON.stringify(proof.sources.map(row => row.file)) !== JSON.stringify(paths)
  || proof.sources[0].inverseEdits.length !== 2) {
  throw Error('Freight template historical proof scope differs');
}

function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 && blob(bytes) === image.gitBlobSha1;
}

function base64(value) {
  if (typeof value !== 'string') throw Error('Freight template exact source inverse differs');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value) throw Error('Freight template exact source inverse differs');
  return bytes;
}

// Both route additions use complete current/predecessor images, with one
// fixed order. No previously accepted source is a fallback for the live one.
const promoterRaw = readFileSync(resolve(__dirname, '../fixtures/admin-promoter-list-predecessor-20261211.json'));
if (sha(promoterRaw) !== '88ac28e37b5edce03c9ec771f819f11ea2f5f9f92e6e2ca677dfee42b7f96a5e') {
  throw Error('Promoter list historical proof differs');
}
const promoter = JSON.parse(decode(promoterRaw));
if (promoter.schema !== 'admin-promoter-list-predecessor/v1'
  || promoter.predecessorCommit !== '22710592a9e30804dc206c5209f278b99a8e3ac3'
  || promoter.predecessorTree !== '92db6763c6c5b321ffc53bf0160a713b3c23f566'
  || JSON.stringify(promoter.sources.map(row => row.file)) !== JSON.stringify([
    'workers-ts/src/routes/adminapi.ts', 'workers-ts/src/services/admin/AdminPermissionService.ts',
  ]) || promoter.report.predecessor.sha256 !== proof.report.current.sha256) {
  throw Error('Promoter list historical proof scope differs');
}

function projectSource(file, source, proof, label) {
  const row = proof.sources.find(item => item.file === file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error(label + ' complete current source differs');
  const bytes = Buffer.from(source, 'utf8');
  if (!matches(bytes, row.current) || decode(bytes) !== source) throw Error(label + ' complete current source differs');
  const parts = [];
  let cursor = 0;
  let previousOffset = -1;
  for (const edit of row.inverseEdits) {
    const after = base64(edit.afterBase64);
    const before = base64(edit.beforeBase64);
    const offset = edit.offset;
    if (!Number.isSafeInteger(offset) || offset <= previousOffset || offset < cursor || offset + after.length > bytes.length
      || (!after.length && !before.length) || !bytes.subarray(offset, offset + after.length).equals(after)) {
      throw Error(label + ' exact source inverse differs');
    }
    parts.push(bytes.subarray(cursor, offset), before);
    cursor = offset + after.length;
    previousOffset = offset;
  }
  const previous = Buffer.concat([...parts, bytes.subarray(cursor)]);
  if (!matches(previous, row.predecessor)) throw Error(label + ' complete predecessor source differs');
  return decode(previous);
}

function projectAdminPromoterListPredecessor(file, source) {
  return projectSource(file, source, promoter, 'Promoter list');
}

function projectAdminProductShippingTemplatePredecessor(file, source) {
  return projectSource(file, source, proof, 'Freight template');
}

function readAdminPromoterListReportProof() {
  return structuredClone(promoter.report);
}

function readAdminProductShippingTemplateReportProof() {
  return structuredClone(proof.report);
}

module.exports = {
  projectAdminProductShippingTemplatePredecessor, readAdminProductShippingTemplateReportProof,
  projectAdminPromoterListPredecessor, readAdminPromoterListReportProof,
};
