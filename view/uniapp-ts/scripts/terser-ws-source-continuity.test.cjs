'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { projectTerserWsPredecessor } = require('./terser-ws-source-continuity.cjs');
const { projectSeckillVisibilityPredecessor } = require('../../../workers-ts/test/helpers/seckillVisibilitySourceBinding.cjs');
const root = resolve(__dirname, '../../..');
const hash = text => createHash('sha256').update(text).digest('hex');
// Independently read from the release's actual pre-upgrade Git commit 10206628.
const predecessors = {
  'workers-ts/package.json': 'ca7e8c5e962e53faae33051d4260acfe8ee12f363805d660aabafc51495f1b65',
  'workers-ts/package-lock.json': '09276cd1ded84d790f76630d43ececa4225de6bd02981b4c6e32d6874c2b4b6a',
  'view/uniapp-ts/package-lock.json': '781507e6d3f23f0597807fe02c2bed99c458522ae1d4763d37720caed3808d13',
  'view/uniapp-ts/scripts/d3-advisory-gate.baseline.json': '3f9c818060156a52217a9ec917cab9f26ad0825c3146e88e38572966b52c002b',
  'view/uniapp-ts/scripts/d3-advisory-gate.test.cjs': 'ad58ad07499ec0a12e3136b51504d16b29fb36c8f2e6ccd1f8c978de6d100aae',
  'workers-ts/test/public-product-estimate-source-continuity.test.ts': '0ecfdfa202168174a7e5037ca801b5f4deb33b3af6b188886b5c97d09687f373',
};

test('the approved patch retains all six changed pre-upgrade source images', () => {
  for (const [file, expected] of Object.entries(predecessors)) {
    const physical = projectSeckillVisibilityPredecessor(file, readFileSync(resolve(root, file), 'utf8'));
    assert.notEqual(hash(physical), expected, file + ' must contain the approved successor');
    assert.equal(hash(projectTerserWsPredecessor(file, physical)), expected, file);
  }
});

test('changed current bytes and already historical images cannot bypass source admission', () => {
  for (const file of Object.keys(predecessors)) {
    const physical = projectSeckillVisibilityPredecessor(file, readFileSync(resolve(root, file), 'utf8'));
    const previous = projectTerserWsPredecessor(file, physical);
    assert.throws(() => projectTerserWsPredecessor(file, physical + '\n'), /complete current source differs/);
    assert.throws(() => projectTerserWsPredecessor(file, previous), /complete current source differs/);
  }
});

test('the current audit fingerprint admits only the approved lock change and retains every advisory rule', () => {
  const file = 'view/uniapp-ts/scripts/d3-advisory-gate.baseline.json';
  const physical = readFileSync(resolve(root, file), 'utf8');
  // This dated lock-only review predates the exact D314 provider identity binding.
  const { projectAdmZipProviderIdentityPredecessor } = require('../../../workers-ts/test/helpers/admZipProviderIdentityHistoricalInput.cjs');
  const current = JSON.parse(projectAdmZipProviderIdentityPredecessor(file, physical)),
    before = JSON.parse(projectTerserWsPredecessor(file, physical));
  const { projectReleaseDependencyPredecessor } = require('../../../workers-ts/test/helpers/releaseDependencyHistoricalInput.cjs');
  const lockFile = 'view/uniapp-ts/package-lock.json';
  const lock = JSON.parse(projectReleaseDependencyPredecessor(lockFile, readFileSync(resolve(root, lockFile), 'utf8')));
  assert.equal(current.lockSemanticSha256, hash(JSON.stringify(lock)));
  assert.notEqual(current.lockSemanticSha256, before.lockSemanticSha256);
  assert.deepEqual(current, { ...before, lockSemanticSha256: current.lockSemanticSha256 });
  assert.equal(Object.hasOwn(current.advisories, '1250823'), false, 'cross-spawn remains unreviewed');
  for (const id of ['1251016', '1251034']) assert.equal(Object.hasOwn(current.advisories, id), false, 'minimatch remains unreviewed');
});
