'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/legacy-news-list-entry-predecessors-20261207.json'));
if (sha(raw) !== 'fd2499caf4ca01ca2ed93b498fe7e0ac7e83a3f29be51a96f7582491ef401b75') throw Error('Legacy news list entry immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'legacy-news-list-entry-predecessors/v1' ||
    proof.predecessorCommit !== '23bc2e143c2793ae2b85b58a4ca120f24e8ba216' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Legacy news list entry historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectLegacyNewsListEntryHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Legacy news list entry complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Legacy news list entry complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Legacy news list entry inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Legacy news list entry complete predecessor differs');
  return decode(predecessor);
}
// Keep the D306 leaf exact; the later historical chain first restores the one
// reviewed provider-helper wiring image required by older dated proofs.
const {projectD308PcProjectionAuthorWiringHistoricalInput}=require('./pcProjectionAuthorWiringHistoricalInput.cjs');
const {projectAdminReadLegacyEntryHistoricalInput}=require('./adminReadLegacyEntryHistoricalInput.cjs');
function projectLegacyNewsListEntryHistoricalChain(file,source) {
  return projectLegacyNewsListEntryHistoricalInput(file, projectD308PcProjectionAuthorWiringHistoricalInput(file,projectAdminReadLegacyEntryHistoricalInput(file,source)));
}
module.exports={
  projectLegacyNewsListEntryHistoricalInput:projectLegacyNewsListEntryHistoricalChain,
  projectD306LegacyNewsListEntryHistoricalInput:projectLegacyNewsListEntryHistoricalInput,
};
