'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-paid-membership-spending-entry-predecessors-20261206.json'));
if (sha(raw) !== 'e364751695b5d0515b7013b4015b0138845ae92fc6bd1999782b864a4203292c') throw Error('Admin paid membership and spending entry immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'admin-paid-membership-spending-entry-predecessors/v1' ||
    proof.predecessorCommit !== '7adbddeca3b4c44efeef6247061bd751782ba4cd' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Admin paid membership and spending entry historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD300AdminPaidMembershipSpendingEntryHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Admin paid membership and spending entry complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Admin paid membership and spending entry complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Admin paid membership and spending entry inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Admin paid membership and spending entry complete predecessor differs');
  return decode(predecessor);
}
const {projectAdminGeographicPaidMembershipRightsEntryHistoricalInput}=require('./adminGeographicPaidMembershipRightsEntryHistoricalInput.cjs');
function projectAdminPaidMembershipSpendingEntryHistoricalInput(file,source){return projectD300AdminPaidMembershipSpendingEntryHistoricalInput(file,projectAdminGeographicPaidMembershipRightsEntryHistoricalInput(file,source));}
module.exports={projectAdminPaidMembershipSpendingEntryHistoricalInput,projectD300AdminPaidMembershipSpendingEntryHistoricalInput};
