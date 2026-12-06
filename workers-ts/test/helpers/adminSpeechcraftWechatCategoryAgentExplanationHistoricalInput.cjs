'use strict';
// Full-image projection for dated proofs only. The current runtime and
// current behavioural tests must read and import the actual release files.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/admin-speechcraft-wechat-category-agent-explanation-predecessors-20261206.json'));
if (sha(raw) !== 'e2c34ad51c3efc5ac274ec8df2fad5d11081a03fc832481071ba1892540423da') throw Error('Admin speechcraft WeChat category and agent explanation immutable source proof differs');
const decode = bytes => new TextDecoder('utf-8', { fatal:true, ignoreBOM:false }).decode(bytes);
const proof = JSON.parse(decode(raw));
if (proof.schema !== 'admin-speechcraft-wechat-category-agent-explanation-predecessors/v1' ||
    proof.predecessorCommit !== '610425b62ad8aa5611b340917f452147c6a43de8' ||
    !Array.isArray(proof.sources) || new Set(proof.sources.map(row=>row.file)).size !== proof.sources.length)
  throw Error('Admin speechcraft WeChat category and agent explanation historical proof scope differs');
function matches(bytes, image) {
  return bytes.length === image.bytes && sha(bytes) === image.sha256 &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex') === image.gitBlobSha1;
}
function projectD297AdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput(file, source) {
  const row = proof.sources.find(entry=>entry.file===file);
  if (!row) return source;
  if (typeof source !== 'string') throw Error('Admin speechcraft WeChat category and agent explanation complete current source differs');
  const current = Buffer.from(source,'utf8');
  if (!matches(current,row.current)) throw Error('Admin speechcraft WeChat category and agent explanation complete current source differs');
  let cursor=0; const parts=[];
  for (const {start,removeBytes,restoreUtf8} of row.inverseEdits) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(removeBytes) || start<cursor ||
      removeBytes<0 || start+removeBytes>current.length || typeof restoreUtf8!=='string')
      throw Error('Admin speechcraft WeChat category and agent explanation inverse differs');
    parts.push(current.subarray(cursor,start),Buffer.from(restoreUtf8,'utf8'));
    cursor=start+removeBytes;
  }
  parts.push(current.subarray(cursor));
  const predecessor=Buffer.concat(parts);
  if (!matches(predecessor,row.predecessor)) throw Error('Admin speechcraft WeChat category and agent explanation complete predecessor differs');
  return decode(predecessor);
}
const {projectAdminCombinationBargainAgreementIndexHistoricalInput}=require('./adminCombinationBargainAgreementIndexHistoricalInput.cjs');
function projectAdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput(file,source){return projectD297AdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput(file,projectAdminCombinationBargainAgreementIndexHistoricalInput(file,source));}
module.exports={projectAdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput,projectD297AdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput};
