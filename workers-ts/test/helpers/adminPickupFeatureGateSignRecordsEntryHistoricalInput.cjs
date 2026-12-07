'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-pickup-feature-gate-sign-records-entry-predecessors-20261207.json'));
if (sha(raw) !== '95eaa5db6348541150d7cd19d7e2b1060d640649df4608ceab955e74ecce8a75') throw Error('Admin pickup feature gate and sign records entry immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'admin-pickup-feature-gate-sign-records-entry-predecessors/v1' ||
    proof.predecessorCommit !== 'a311fbd6abf67d2c6662875113fa1efcf8781d8f' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Admin pickup feature gate and sign records entry historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD303AdminPickupFeatureGateSignRecordsEntryHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Admin pickup feature gate and sign records entry complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Admin pickup feature gate and sign records entry complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Admin pickup feature gate and sign records entry inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Admin pickup feature gate and sign records entry complete predecessor differs');
  return decode(predecessor);
}
const {projectBoundedDistributionReportEntryHistoricalInput}=require('./boundedDistributionReportEntryHistoricalInput.cjs');
function projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput(file,source){return projectD303AdminPickupFeatureGateSignRecordsEntryHistoricalInput(file,projectBoundedDistributionReportEntryHistoricalInput(file,source));}
module.exports={projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput,projectD303AdminPickupFeatureGateSignRecordsEntryHistoricalInput};
