'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectAccountSettingsHistoricalInput } = require('./accountSettingsHistoricalInput.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/product-community-compiler-budget-predecessors-20261205.json'));
if (sha(raw) !== 'ee8a0093b3174ceecf4eb197ae1e2ea53caa651c756b9c80a1b55070b93a017f') throw Error('Product community and compiler budget immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'product-community-compiler-budget-predecessors/v1' ||
    proof.predecessorCommit !== 'db26711f8841e824ec2daed82848865ac772f38b' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Product community and compiler budget historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD289ProductCommunityCompilerBudgetHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Product community and compiler budget complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Product community and compiler budget complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Product community and compiler budget inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Product community and compiler budget complete predecessor differs');
  return decode(predecessor);
}
function projectProductCommunityCompilerBudgetHistoricalInput(file, source) {
  return projectD289ProductCommunityCompilerBudgetHistoricalInput(file, projectAccountSettingsHistoricalInput(file, source));
}
module.exports={projectProductCommunityCompilerBudgetHistoricalInput,projectD289ProductCommunityCompilerBudgetHistoricalInput};
