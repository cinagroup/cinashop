'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-geographic-paid-membership-rights-entry-predecessors-20261206.json'));
if (sha(raw) !== '21cffa8c181d3e069996b58f4319f416b17d6f7b44a02d84df597e0aeef311f7') throw Error('Admin geographic and paid membership rights entry immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'admin-geographic-paid-membership-rights-entry-predecessors/v1' ||
    proof.predecessorCommit !== 'e13dddc22f43310978cb4f285594a2af94c24424' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Admin geographic and paid membership rights entry historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD301AdminGeographicPaidMembershipRightsEntryHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Admin geographic and paid membership rights entry complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Admin geographic and paid membership rights entry complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Admin geographic and paid membership rights entry inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Admin geographic and paid membership rights entry complete predecessor differs');
  return decode(predecessor);
}
const {projectAdminRefundReasonPointsLedgerEntryHistoricalInput}=require('./adminRefundReasonPointsLedgerEntryHistoricalInput.cjs');
function projectAdminGeographicPaidMembershipRightsEntryHistoricalInput(file,source){return projectD301AdminGeographicPaidMembershipRightsEntryHistoricalInput(file,projectAdminRefundReasonPointsLedgerEntryHistoricalInput(file,source));}
module.exports={projectAdminGeographicPaidMembershipRightsEntryHistoricalInput,projectD301AdminGeographicPaidMembershipRightsEntryHistoricalInput};
