'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectAdminShippingWalletBillHistoricalInput } = require('./adminShippingWalletBillHistoricalInput.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-decorative-order-notice-predecessors-20261206.json'));
if (sha(raw) !== 'f562669acadb24ec5595a15c2ee6e644613e31e2a256cfae4a6289a57e725602') throw Error('Admin decorative and order notice immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'admin-decorative-order-notice-predecessors/v1' ||
    proof.predecessorCommit !== '6d8b1f4a582240c75055b2d2fa9afaefe792de9e' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Admin decorative and order notice historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD293AdminDecorativeOrderNoticeHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Admin decorative and order notice complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Admin decorative and order notice complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Admin decorative and order notice inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Admin decorative and order notice complete predecessor differs');
  return decode(predecessor);
}
function projectAdminDecorativeOrderNoticeHistoricalInput(file, source) {
  return projectD293AdminDecorativeOrderNoticeHistoricalInput(file, projectAdminShippingWalletBillHistoricalInput(file, source));
}
module.exports={projectAdminDecorativeOrderNoticeHistoricalInput,projectD293AdminDecorativeOrderNoticeHistoricalInput};
