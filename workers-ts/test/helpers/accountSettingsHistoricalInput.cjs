'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectAdminFormSettingsLogoutHistoricalInput } = require('./adminFormSettingsLogoutHistoricalInput.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/account-settings-route-predecessors-20261205.json'));
if (sha(raw) !== '7bc8d5a79358877a8b0791c7d8c64b7812e89e53b598f2d65082bba26499cc98') throw Error('Account settings route immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'account-settings-route-predecessors/v1' ||
    proof.predecessorCommit !== '05a6bc2e261b1ac35bdad9e4cb2c5ce3091cd3a5' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Account settings route historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD290AccountSettingsHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Account settings route complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Account settings route complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Account settings route inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Account settings route complete predecessor differs');
  return decode(predecessor);
}
function projectAccountSettingsHistoricalInput(file, source) {
  return projectD290AccountSettingsHistoricalInput(file, projectAdminFormSettingsLogoutHistoricalInput(file, source));
}
module.exports={projectAccountSettingsHistoricalInput,projectD290AccountSettingsHistoricalInput};
