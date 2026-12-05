'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectWalletPublicBadgesHistoricalInput } = require('./walletPublicBadgesHistoricalInput.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/wallet-recommendations-app-observed-predecessors-20261204.json'));
if (sha(raw) !== '25eead1875af7eef7a8d5c8c010e3a507fe07dc086eb024a6d58ca582c229972') throw Error('Wallet recommendations immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'wallet-recommendations-app-observed-predecessors/v1' ||
    proof.predecessorCommit !== '6a86a5d6c063ab1c420a424e5ecbc38cc22e4bf5' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Wallet recommendations historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectWalletRecommendationsHistoricalInput(file, source) {
  source = projectWalletPublicBadgesHistoricalInput(file, source);
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Wallet recommendations complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Wallet recommendations complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Wallet recommendations inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Wallet recommendations complete predecessor differs');
  return decode(predecessor);
}
module.exports={projectWalletRecommendationsHistoricalInput};
