'use strict';
// Exact historical source view only. The runtime detail reads its current
// data and serializes it without consulting these predecessor images.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectHomeCouponHistoricalInput } = require('./homeCouponHistoricalInput.cjs');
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
const displayRaw = readFileSync(resolve(__dirname, '../fixtures/seckill-detail-product-display-source-20261202.json'));
if (sha(displayRaw) !== '3cbcaf0fdc57153aed5881603f266b8a5c70f48438c886bfad6ea2a23b9f6504') throw Error('Seckill detail product display immutable proof differs');
const display = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(displayRaw));
if (display.file !== files[0] || display.currentCommit !== 'a7f81f89777bc3413ae1e191222a297dfec603be' || display.predecessorCommit !== '592522c686590af44d15f82437b48e72a6e48c33')
  throw Error('Seckill detail product display proof scope differs');

const scheduleRaw = readFileSync(resolve(__dirname, '../fixtures/seckill-detail-display-schedule-source-20261202.json'));
if (sha(scheduleRaw) !== '16c16f77683456bd740a1a1451e18d7a37b97d9f8ffdf6b3745c25e2cca2bfc3') throw Error('Seckill schedule source proof differs');
const schedule = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(scheduleRaw));
if (schedule.predecessorCommit !== 'b799e18027a3a41082f19df4af3495cb37dee527' || JSON.stringify(schedule.sources.map(row => row.file)) !== JSON.stringify(files))
  throw Error('Seckill schedule source scope differs');

const attributeRaw = readFileSync(resolve(__dirname, '../fixtures/seckill-detail-product-attr-source-20261202.json'));
if (sha(attributeRaw) !== '148eecdd1202be7064d9656d6d3156620c4654601fe7accfd14a338eb38b5883') throw Error('Seckill dimension source proof differs');
const attribute = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(attributeRaw));
if (attribute.predecessorCommit !== '9a17ad6723b7c25a690592e90171094c7a8eee40' || attribute.file !== files[0])
  throw Error('Seckill dimension source scope differs');

const replyRaw = readFileSync(resolve(__dirname, '../fixtures/seckill-default-reply-stats-source-20261203.json'));
if (sha(replyRaw) !== '376cbd567afa7f73a96fbca98834d36f5c2705a9fb8aaf461ff9789ad15de54c') throw Error('Seckill reply stats source proof differs');
const reply = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(replyRaw));
if (reply.predecessorCommit !== '07cae0deacb6398fb4ab9a4f03e68977a9f3abd0' || reply.file !== files[0])
  throw Error('Seckill reply stats source scope differs');

const listRaw = readFileSync(resolve(__dirname, '../fixtures/seckill-list-metadata-predecessor-20261203.json'));
if (sha(listRaw) !== '5d2da78c9a442e961ba134ccbacfea867937203760dd38a4ce5bcffcecf69b6b') throw Error('Seckill list metadata source proof differs');
const list = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(listRaw));
if (list.predecessorCommit !== 'c6623b49194d293a0ae7d27e6b7439dbfb944c38' || list.file !== files[0])
  throw Error('Seckill list metadata source scope differs');

const combinationRaw = readFileSync(resolve(__dirname, '../fixtures/combination-list-metadata-predecessor-20261203.json'));
if (sha(combinationRaw) !== '807f63453bc00f183ed654df06bef2c57ebd251bc9af52df117ab00e4b5e3cd0') throw Error('Combination list metadata source proof differs');
const combination = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(combinationRaw));
if (combination.predecessorCommit !== 'e8f515ac0fddea0e8327c3f0da74bdc8e6d9e90a' || combination.file !== files[0])
  throw Error('Combination list metadata source scope differs');
const bargainRaw = readFileSync(resolve(__dirname, '../fixtures/bargain-list-metadata-predecessor-20261203.json'));
if (sha(bargainRaw) !== 'eef23ee19ae78d5aafbbe4640bb950484e2e9de937b3ef8263a713c358a48f86') throw Error('Bargain list metadata source proof differs');
const bargain = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bargainRaw));
if (bargain.predecessorCommit !== 'd92b307ae648de7869777d991c2cb969807ef196' || bargain.file !== files[0])
  throw Error('Bargain list metadata source scope differs');
const integralRaw = readFileSync(resolve(__dirname, '../fixtures/integral-list-metadata-predecessor-20261203.json'));
if (sha(integralRaw) !== '075b526c8ca5e81c342c9a4405905e4a87ae96125b0ca3dbf31006573a8c3971') throw Error('Integral list metadata source proof differs');
const integral = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(integralRaw));
if (integral.predecessorCommit !== '14b479a69fac23d74bc611c7f33846f0333e3dbc' || integral.file !== files[0])
  throw Error('Integral list metadata source scope differs');
function projectIntegralListMetadataPredecessor(file, source) {
  if (file === files[1]) source = projectHomeCouponHistoricalInput(file, source);
  return file === integral.file ? restore(integral, source, 2) : source;
}

function projectBargainListMetadataPredecessor(file, source) {
  source = projectIntegralListMetadataPredecessor(file, source);
  return file === bargain.file ? restore(bargain, source, 3) : source;
}

function projectCombinationListMetadataPredecessor(file, source) {
  source = projectBargainListMetadataPredecessor(file, source);
  return file === combination.file ? restore(combination, source, 2) : source;
}

function projectSeckillListMetadataPredecessor(file, source) {
  source = projectCombinationListMetadataPredecessor(file, source);
  return file === list.file ? restore(list, source, 4) : source;
}

function projectSeckillReplyStatsPredecessor(file, source) {
  source = projectSeckillListMetadataPredecessor(file, source);
  return file === reply.file ? restore(reply, source, 1) : source;
}

function projectSeckillAttributePredecessor(file, source) {
  source = projectSeckillReplyStatsPredecessor(file, source);
  return file === attribute.file ? restore(attribute, source, 4) : source;
}

function projectSeckillDisplaySchedulePredecessor(file, source) {
  source = projectSeckillAttributePredecessor(file, source);
  const index = files.indexOf(file);
  return index === -1 ? source : restore(schedule.sources[index], source, [7, 2][index]);
}

function projectSeckillDetailProductPredecessor(file, source) {
  source = projectSeckillDisplaySchedulePredecessor(file, source);
  return file === display.file ? restore(display, source, 7) : source;
}

function projectSeckillDefaultPersonalDataPredecessor(file, source) {
  const row = proof.sources.find(item => item.file === file);
  return row ? restore(row, projectSeckillDetailProductPredecessor(file, source), file === files[0] ? 4 : 2) : source;
}

function restore(row, source, expectedEdits) {
  if (!whole(source, row.current)) throw Error('Seckill default personal data complete current source differs');
  if (!Array.isArray(row.inverseEdits) || row.inverseEdits.length !== expectedEdits)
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
module.exports = { projectIntegralListMetadataPredecessor, projectBargainListMetadataPredecessor, projectCombinationListMetadataPredecessor, projectSeckillListMetadataPredecessor, projectSeckillReplyStatsPredecessor, projectSeckillAttributePredecessor, projectSeckillDisplaySchedulePredecessor, projectSeckillDetailProductPredecessor, projectSeckillDefaultPersonalDataPredecessor };
