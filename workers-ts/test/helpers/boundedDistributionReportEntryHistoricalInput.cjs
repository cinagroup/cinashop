'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/bounded-distribution-report-entry-predecessors-20261207.json'));
if (sha(raw) !== '884b9ac4f3e80d933f8542c85bb9bd920f93523cc9974c38cfd7b6e733287077') throw Error('Bounded distribution report entry immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'bounded-distribution-report-entry-predecessors/v1' ||
    proof.predecessorCommit !== '1eb9117beecf35b570ec37b1b4d422a862fa8e86' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Bounded distribution report entry historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD304BoundedDistributionReportEntryHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Bounded distribution report entry complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Bounded distribution report entry complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Bounded distribution report entry inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Bounded distribution report entry complete predecessor differs');
  return decode(predecessor);
}
const {projectRankingRefundRecordsEntryHistoricalInput}=require('./rankingRefundRecordsEntryHistoricalInput.cjs');
function projectBoundedDistributionReportEntryHistoricalInput(file,source){return projectD304BoundedDistributionReportEntryHistoricalInput(file,projectRankingRefundRecordsEntryHistoricalInput(file,source));}
module.exports={projectBoundedDistributionReportEntryHistoricalInput,projectD304BoundedDistributionReportEntryHistoricalInput};
