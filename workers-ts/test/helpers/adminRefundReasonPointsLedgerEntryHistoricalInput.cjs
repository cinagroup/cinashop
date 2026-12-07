'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-refund-reason-points-ledger-entry-predecessors-20261206.json'));
if (sha(raw) !== '9b7f832a0102b29754c7606d6114db8439fec18fff3cf5b963047e24fb4467a5') throw Error('Admin refund reason and points ledger entry immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'admin-refund-reason-points-ledger-entry-predecessors/v1' ||
    proof.predecessorCommit !== 'da46e90af450c5c71f8ce74ccce140a1411642ae' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Admin refund reason and points ledger entry historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD302AdminRefundReasonPointsLedgerEntryHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Admin refund reason and points ledger entry complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Admin refund reason and points ledger entry complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Admin refund reason and points ledger entry inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Admin refund reason and points ledger entry complete predecessor differs');
  return decode(predecessor);
}
const {projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput}=require('./adminPickupFeatureGateSignRecordsEntryHistoricalInput.cjs');
function projectAdminRefundReasonPointsLedgerEntryHistoricalInput(file,source){return projectD302AdminRefundReasonPointsLedgerEntryHistoricalInput(file,projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput(file,source));}
module.exports={projectAdminRefundReasonPointsLedgerEntryHistoricalInput,projectD302AdminRefundReasonPointsLedgerEntryHistoricalInput};
