'use strict';
// Exact historical source view only. The runtime detail reads its current
// data and serializes it without consulting these predecessor images.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const sha = source => createHash('sha256').update(source).digest('hex');
const blob = source => createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');
const whole = (source, image) => typeof source === 'string' && Buffer.byteLength(source) === image.bytes
  && sha(source) === image.sha256 && blob(source) === image.gitBlobSha1;
const raw = readFileSync(resolve(__dirname, '../fixtures/seckill-default-personal-data-source-binding-20261202.json'));
if (sha(raw) !== '68850e89becce9dbbee1e42de632e1886d68f6553a883cd1f569934381de8f4b')
  throw Error('Seckill default personal data immutable proof differs');
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw));
const files = [
  'workers-ts/src/services/activity/ActivityService.ts',
  'workers-ts/src/controllers/api/v1/UserActivityController.ts',
];
if (proof.version !== 1 || proof.baseCommit !== '848de55132930854310872968174d25f94526bd8'
    || !Array.isArray(proof.sources) || JSON.stringify(proof.sources.map(row => row.file)) !== JSON.stringify(files))
  throw Error('Seckill default personal data proof scope differs');
function projectSeckillDefaultPersonalDataPredecessor(file, source) {
  const row = proof.sources.find(item => item.file === file);
  if (!row) return source;
  if (!whole(source, row.current)) throw Error('Seckill default personal data complete current source differs');
  if (!Array.isArray(row.inverseEdits) || row.inverseEdits.length !== (file === files[0] ? 4 : 2))
    throw Error('Seckill default personal data exact inverse differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let boundary = 0;
  for (const edit of row.inverseEdits) {
    if (!Number.isSafeInteger(edit.start) || edit.start < boundary || !Array.isArray(edit.after)
        || !Array.isArray(edit.before) || !edit.after.length || edit.start + edit.after.length > lines.length
        || !edit.after.every(line => typeof line === 'string') || !edit.before.every(line => typeof line === 'string')
        || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
      throw Error('Seckill default personal data exact inverse differs');
    boundary = edit.start + edit.after.length;
  }
  for (const edit of [...row.inverseEdits].reverse()) lines.splice(edit.start, edit.after.length, ...edit.before);
  const previous = lines.join('');
  if (!whole(previous, row.predecessor)) throw Error('Seckill default personal data complete predecessor differs');
  return previous;
}
module.exports = { projectSeckillDefaultPersonalDataPredecessor };
