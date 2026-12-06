'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectAdminIntegralDiscountGrowthRecordsHistoricalInput } = require('./adminIntegralDiscountGrowthRecordsHistoricalInput.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-shipping-wallet-bill-predecessors-20261206.json'));
if (sha(raw) !== '7f75ffbc943c9b1b1bc723a0e7acb347040300266ead63485babcbda5761bda3') throw Error('Admin shipping and wallet bill immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'admin-shipping-wallet-bill-predecessors/v1' ||
    proof.predecessorCommit !== 'c2adae78f2cfb15b86d24936ebefb3730eea7276' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Admin shipping and wallet bill historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD294AdminShippingWalletBillHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Admin shipping and wallet bill complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Admin shipping and wallet bill complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Admin shipping and wallet bill inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Admin shipping and wallet bill complete predecessor differs');
  return decode(predecessor);
}
function projectAdminShippingWalletBillHistoricalInput(file, source) {
  return projectD294AdminShippingWalletBillHistoricalInput(file, projectAdminIntegralDiscountGrowthRecordsHistoricalInput(file, source));
}
module.exports={projectAdminShippingWalletBillHistoricalInput,projectD294AdminShippingWalletBillHistoricalInput};
