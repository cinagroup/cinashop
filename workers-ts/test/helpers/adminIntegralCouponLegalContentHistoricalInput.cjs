'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-integral-coupon-legal-content-predecessors-20261206.json'));
if (sha(raw) !== 'dfae39b7446ae6c3a534ee5811468989d678c654b8e99610bbc45b91dfafd8a4') throw Error('Admin integral coupon and legal content immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'admin-integral-coupon-legal-content-predecessors/v1' ||
    proof.predecessorCommit !== '0681cee48be7741cb2c78d667627c3051e813c6a' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Admin integral coupon and legal content historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD299AdminIntegralCouponLegalContentHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Admin integral coupon and legal content complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Admin integral coupon and legal content complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Admin integral coupon and legal content inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Admin integral coupon and legal content complete predecessor differs');
  return decode(predecessor);
}
const {projectAdminPaidMembershipSpendingEntryHistoricalInput}=require('./adminPaidMembershipSpendingEntryHistoricalInput.cjs');
function projectAdminIntegralCouponLegalContentHistoricalInput(file,source){return projectD299AdminIntegralCouponLegalContentHistoricalInput(file,projectAdminPaidMembershipSpendingEntryHistoricalInput(file,source));}
module.exports={projectAdminIntegralCouponLegalContentHistoricalInput,projectD299AdminIntegralCouponLegalContentHistoricalInput};
