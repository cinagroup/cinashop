'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectInviteDashboardHistoricalInput } = require('./inviteDashboardHistoricalInput.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/search-discovery-staff-proof-predecessors-20261204.json'));
if (sha(raw) !== 'f3ff85fce4d9d730fc77463dfa449e75270c5f1956d752089a6603c88819f869') throw Error('Search discovery immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'search-discovery-staff-proof-predecessors/v1' ||
    proof.predecessorCommit !== '8b3cf2df9274ddbc72e1060cb5e602d0a61359a1' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Search discovery historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectSearchDiscoveryHistoricalInput(file, source) {
  source = projectInviteDashboardHistoricalInput(file, source);
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Search discovery complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Search discovery complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Search discovery inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Search discovery complete predecessor differs');
  return decode(predecessor);
}
module.exports={projectSearchDiscoveryHistoricalInput};
