'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectAdminDecorativeOrderNoticeHistoricalInput } = require('./adminDecorativeOrderNoticeHistoricalInput.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-cms-user-read-predecessors-20261205.json'));
if (sha(raw) !== '5b095306d556711d2ad6272d5d2c1abeccc43fb99d9617a1bb8ce82ee4db4940') throw Error('Admin CMS and user read immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'admin-cms-user-read-predecessors/v1' ||
    proof.predecessorCommit !== '0da7b94313000312debc42a4d1e2929da8b23d25' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Admin CMS and user read historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD292AdminCmsUserReadHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Admin CMS and user read complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Admin CMS and user read complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Admin CMS and user read inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Admin CMS and user read complete predecessor differs');
  return decode(predecessor);
}
function projectAdminCmsUserReadHistoricalInput(file, source) {
  return projectD292AdminCmsUserReadHistoricalInput(file, projectAdminDecorativeOrderNoticeHistoricalInput(file, source));
}
module.exports={projectAdminCmsUserReadHistoricalInput,projectD292AdminCmsUserReadHistoricalInput};
