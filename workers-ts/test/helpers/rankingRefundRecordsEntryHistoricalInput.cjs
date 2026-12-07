'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/ranking-refund-records-entry-predecessors-20261207.json'));
if (sha(raw) !== 'f5d8ce5984e7eae1a6a365f8e698c9862ec1e50249d2816ca28876b61c4eddde') throw Error('Ranking and refund records entry immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'ranking-refund-records-entry-predecessors/v1' ||
    proof.predecessorCommit !== '6322a68906fdcd0eefb57f90dc27ab2507343866' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Ranking and refund records entry historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD305RankingRefundRecordsEntryHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Ranking and refund records entry complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Ranking and refund records entry complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Ranking and refund records entry inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Ranking and refund records entry complete predecessor differs');
  return decode(predecessor);
}
const {projectLegacyNewsListEntryHistoricalInput}=require('./legacyNewsListEntryHistoricalInput.cjs');
function projectRankingRefundRecordsEntryHistoricalInput(file,source){return projectD305RankingRefundRecordsEntryHistoricalInput(file,projectLegacyNewsListEntryHistoricalInput(file,source));}
module.exports={projectRankingRefundRecordsEntryHistoricalInput,projectD305RankingRefundRecordsEntryHistoricalInput};
