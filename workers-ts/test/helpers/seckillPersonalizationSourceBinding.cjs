'use strict';
// Historical source projection only. Runtime personalization uses the current
// service, authenticated UID and existing design-reader behavior directly.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = source => createHash('sha256').update(source).digest('hex');
const raw = readFileSync(resolve(__dirname, '../fixtures/seckill-personalization-source-binding-20261202.json'));
if (sha(raw) !== '1600692bd469226c360a624fb73b01ba2e2a6046dac39fb0afb3a8367d1137b7')
  throw Error('Seckill personalization immutable proof differs');
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw));
const fileName = 'workers-ts/src/services/activity/ActivityService.ts';
if (proof.version !== 1 || proof.baseCommit !== '2455b6ecf3ace23beedf38f51c89fc2fe0f0e11c'
    || !Array.isArray(proof.sources) || proof.sources.length !== 1 || proof.sources[0].file !== fileName)
  throw Error('Seckill personalization proof scope differs');
const row = proof.sources[0];
function projectSeckillPersonalizationPredecessor(file, source) {
  if (file !== fileName) return source;
  if (typeof source !== 'string' || Buffer.byteLength(source) !== row.current.bytes || sha(source) !== row.current.sha256)
    throw Error('Seckill personalization complete current source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  if (!Array.isArray(row.inverseEdits) || row.inverseEdits.length !== 1)
    throw Error('Seckill personalization exact inverse differs');
  const edit = row.inverseEdits[0];
  if (!Number.isSafeInteger(edit.start) || edit.start < 0 || edit.start + 1 > lines.length
      || edit.after.length !== 1 || edit.before.length !== 1 || lines[edit.start] !== edit.after[0]
      || edit.after[0].split('readActivityDetailDesign(this.container.db,item,1,uid)').length !== 2
      || edit.before[0] !== edit.after[0].replace('readActivityDetailDesign(this.container.db,item,1,uid)',
        'readActivityDetailDesign(this.container.db,item,1,0)'))
    throw Error('Seckill personalization exact inverse differs');
  lines.splice(edit.start, 1, edit.before[0]);
  const previous = lines.join('');
  if (Buffer.byteLength(previous) !== row.predecessor.bytes || sha(previous) !== row.predecessor.sha256)
    throw Error('Seckill personalization complete predecessor differs');
  return previous;
}
module.exports = { projectSeckillPersonalizationPredecessor };
