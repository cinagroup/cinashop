'use strict';
// Test-only exact fully bound D309 route image. Current imports, router tests,
// and route inventory continue to read the actual D310 source.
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
function projectSupplierOwnedMetadataRoutePredecessor(name, source) {
  if (name !== file) return source;
  const row = proof.source;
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
module.exports = { projectSupplierOwnedMetadataRoutePredecessor };
