'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectAdminCmsUserReadHistoricalInput } = require('./adminCmsUserReadHistoricalInput.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-form-settings-logout-predecessors-20261205.json'));
if (sha(raw) !== '8a253380c9f689856b1631f09ef27e0bae60c961313c8cbceedde5be53548c1d') throw Error('Admin form and settings logout immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'admin-form-settings-logout-predecessors/v1' ||
    proof.predecessorCommit !== '075e8bc694692e40285cddc061e7a32fa3ac2575' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Admin form and settings logout historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD291AdminFormSettingsLogoutHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Admin form and settings logout complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Admin form and settings logout complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Admin form and settings logout inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Admin form and settings logout complete predecessor differs');
  return decode(predecessor);
}
function projectAdminFormSettingsLogoutHistoricalInput(file, source) {
  return projectD291AdminFormSettingsLogoutHistoricalInput(file, projectAdminCmsUserReadHistoricalInput(file, source));
}
module.exports={projectAdminFormSettingsLogoutHistoricalInput,projectD291AdminFormSettingsLogoutHistoricalInput};
