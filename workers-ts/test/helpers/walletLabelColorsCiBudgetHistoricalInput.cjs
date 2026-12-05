'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectProductCommunityCompilerBudgetHistoricalInput } = require('./productCommunityCompilerBudgetHistoricalInput.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/wallet-label-colors-ci-budget-predecessors-20261204.json'));
if (sha(raw) !== '5fc9a05da43a9e6ef88e63088f86a93202a731dceb977ef7e44b70587f7e1e7d') throw Error('Wallet label colors and CI budget immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'wallet-label-colors-ci-budget-predecessors/v1' ||
    proof.predecessorCommit !== 'c8e489d49e82632c127b18fc4cd4046dd032a358' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Wallet label colors and CI budget historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD288WalletLabelColorsCiBudgetHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Wallet label colors and CI budget complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Wallet label colors and CI budget complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Wallet label colors and CI budget inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Wallet label colors and CI budget complete predecessor differs');
  return decode(predecessor);
}
function projectWalletLabelColorsCiBudgetHistoricalInput(file, source) {
  return projectD288WalletLabelColorsCiBudgetHistoricalInput(file, projectProductCommunityCompilerBudgetHistoricalInput(file, source));
}
module.exports={projectWalletLabelColorsCiBudgetHistoricalInput, projectD288WalletLabelColorsCiBudgetHistoricalInput};
