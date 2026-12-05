'use strict';
// Exact historical source view only. Runtime code consumes the request
// environment directly; this layer neither executes nor substitutes it.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = source => createHash('sha256').update(source).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/seckill-controller-environment-source-binding-20261202.json'));
if (sha(raw) !== '3cd864274920237ded69a8e86d227b2297fa1c7e81960193a7529424851bd6bc')
  throw Error('Seckill controller environment immutable proof differs');
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw));
const fileName = 'workers-ts/src/controllers/api/v1/UserActivityController.ts';
if (proof.version !== 1 || proof.baseCommit !== 'e38f502702f14edd7ba470254f41c6c0613c7253'
    || !Array.isArray(proof.sources) || proof.sources.length !== 1 || proof.sources[0].file !== fileName)
  throw Error('Seckill controller environment proof scope differs');
const row = proof.sources[0];
function projectSeckillControllerEnvironmentPredecessor(file, source) {
  if (file !== fileName) return source;
  if (typeof source !== 'string' || Buffer.byteLength(source) !== row.current.bytes || sha(source) !== row.current.sha256)
    throw Error('Seckill controller environment complete current source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  if (!Array.isArray(row.inverseEdits) || row.inverseEdits.length !== 1)
    throw Error('Seckill controller environment exact inverse differs');
  const edit = row.inverseEdits[0];
  if (edit.start !== 497 || edit.start + 1 > lines.length
      || JSON.stringify(edit.after) !== JSON.stringify(['  const svc = new ActivityService(c.get("container"), c.env);\n'])
      || JSON.stringify(edit.before) !== JSON.stringify(['  const svc = new ActivityService(c.get("container"));\n'])
      || lines[edit.start] !== edit.after[0])
    throw Error('Seckill controller environment exact inverse differs');
  lines.splice(edit.start, 1, edit.before[0]);
  const previous = lines.join('');
  if (Buffer.byteLength(previous) !== row.predecessor.bytes || sha(previous) !== row.predecessor.sha256)
    throw Error('Seckill controller environment complete predecessor differs');
  return previous;
}
module.exports = { projectSeckillControllerEnvironmentPredecessor };
