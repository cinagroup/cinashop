'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectAdminSeckillWechatMemberClauseHistoricalInput } = require('./adminSeckillWechatMemberClauseHistoricalInput.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-integral-discount-growth-records-predecessors-20261206.json'));
if (sha(raw) !== 'a5fc1ac23a8ff1113ebf1e7baaa685c7452794d4d946b04439eebd91afc02faf') throw Error('Admin integral discount and growth records immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'admin-integral-discount-growth-records-predecessors/v1' ||
    proof.predecessorCommit !== '6a9669b9269eed08f9d6ccef572161ee3ec28ad1' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Admin integral discount and growth records historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Admin integral discount and growth records complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Admin integral discount and growth records complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Admin integral discount and growth records inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Admin integral discount and growth records complete predecessor differs');
  return decode(predecessor);
}
function projectAdminIntegralDiscountGrowthRecordsHistoricalInput(file, source) {
  return projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput(file, projectAdminSeckillWechatMemberClauseHistoricalInput(file, source));
}
module.exports={projectAdminIntegralDiscountGrowthRecordsHistoricalInput,projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput};
