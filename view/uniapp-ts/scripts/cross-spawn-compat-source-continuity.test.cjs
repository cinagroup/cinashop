'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { isCrossSpawnCompatibilitySource, projectCrossSpawnCompatibilityPredecessor } = require('./cross-spawn-compat-source-continuity.cjs');
const { projectLegacyBrowserEntryHistoricalInput } = require('../../../workers-ts/test/helpers/legacyBrowserEntryHistoricalInput.cjs');
const root = resolve(__dirname, '../../..');
const hash = value => createHash('sha256').update(value).digest('hex');
// Keep the original D311 current image strict; D313 only changes historical
// reader/test sources, not package/lock, audit metadata or runtime behavior.
const physical = file => projectLegacyBrowserEntryHistoricalInput(file, readFileSync(resolve(root, file), 'utf8'));
const previous = file => projectCrossSpawnCompatibilityPredecessor(file, physical(file));
// Whole actual D310 Git source hashes independent of the inverse fixture.
const predecessorHashes = {
  'view/common/language-core-minimatch.test.mjs': 'e6e9c489a239b59f4e9ba93678a97a59d14092a8e97017cf27193e2895086b79',
  'view/uniapp-ts/package-lock.json': '1a7a052379dea019834fee2d637536d946dff4fe774d944a80d21864a6abc3c0',
  'view/uniapp-ts/package.json': 'f30a220de4ce3c7ad25b6388abb5f7a9559167cfb4e76317fed8fbbba75b7a3e',
  'view/uniapp-ts/scripts/d3-advisory-gate.baseline.json': 'f938629c713a871345fbe810f0f70bf8a12f0e4febae0ba711abab78eb86965c',
  'view/uniapp-ts/scripts/d3-advisory-gate.test.cjs': '611488dba798e70c957558f028bd0429beb006485a3f0683d84494e08e47413e',
  'view/uniapp-ts/scripts/minimatch-consumer-boundary.test.cjs': '531f4e3110a063e13e230a193b14f94cc64cca286253464f70682ebd0470c0e5',
  'view/uniapp-ts/scripts/minimatch-patch-source-continuity.cjs': '89626a6d54a6125a578f730b7920a9beed9533e6c11e0e22df78ff1dd8d970ac',
  'view/uniapp-ts/scripts/minimatch-patch-source-continuity.test.cjs': '60c5f0510d1b315f8abfc5b85b2297b63d4c5f30cb7be82b436610b783195a2f',
  'view/uniapp-ts/scripts/uni-runtime-ci-partition.cjs': '26a63747ab8fdf27583c9ca08d725b26a760e349859e791d7d16854043218530',
  'view/uniapp-ts/scripts/uni-runtime-ci-partition.json': '6a2965ea721658b3f9692d85a65c56018c7c7962c4d9532de5779fece8cc12ba',
  'workers-ts/test/legacy-news-list-theme-host-correction-source.test.ts': 'bc82ad2aa23563e2710e281568d5fec78307c1b07bc786d8719670dd33ff7072',
};

test('approved D311 compatibility patch retains every complete D310 source image and rejects drift', () => {
  for (const [file, expected] of Object.entries(predecessorHashes)) {
    const current = physical(file), prior = previous(file);
    assert.equal(isCrossSpawnCompatibilitySource(file), true, file);
    assert.notEqual(hash(current), expected, file);
    assert.equal(hash(prior), expected, file);
    assert.throws(() => projectCrossSpawnCompatibilityPredecessor(file, current + '\n'), /complete current source differs/);
    assert.throws(() => projectCrossSpawnCompatibilityPredecessor(file, prior), /complete current source differs/);
  }
  const unrelated = 'workers-ts/tsconfig.json';
  assert.equal(isCrossSpawnCompatibilitySource(unrelated), false);
  assert.equal(projectCrossSpawnCompatibilityPredecessor(unrelated, physical(unrelated)), physical(unrelated));
  assert.equal(hash(physical('workers-ts/test/fixtures/minimatch-patch-source-continuity-20261208.json')),
    '7743dc696bd4bcb29d47647c246450950101bec662c6762bdeb49116191d6a63');
});

test('approved cross-spawn update changes only one exact Uni lock node and two parent overrides', () => {
  const packageFile = 'view/uniapp-ts/package.json', lockFile = 'view/uniapp-ts/package-lock.json';
  const oldPackage = JSON.parse(previous(packageFile)), oldLock = JSON.parse(previous(lockFile));
  const currentPackage = JSON.parse(physical(packageFile)), currentLock = JSON.parse(physical(lockFile));
  const parents = ['cross-env@7.0.3', 'execa@5.1.1'];
  assert.equal(oldPackage.overrides['cross-spawn'], undefined);
  for (const parent of parents) {
    assert.equal(oldPackage.overrides[parent], undefined, parent);
    oldPackage.overrides[parent] = { 'cross-spawn': '7.1.1' };
  }
  assert.deepEqual(currentPackage, oldPackage);
  const key = 'node_modules/cross-spawn';
  assert.deepEqual(Object.keys(oldLock.packages).filter(name => name.endsWith('/cross-spawn')), [key]);
  assert.equal(oldLock.packages[key].version, '7.0.6');
  oldLock.packages[key].version = '7.1.1';
  oldLock.packages[key].resolved = 'https://registry.npmjs.org/cross-spawn/-/cross-spawn-7.1.1.tgz';
  oldLock.packages[key].integrity = 'sha512-5C1f5EJPk6MZcJQRmWrfv8T5Vo+9H/OIZTOJdrTAZlmQDeMdmZxMQD6IHJMkvmF253SajbDvJ8UHJy3xjj9tyA==';
  assert.deepEqual(currentLock, oldLock);
  assert.equal(hash(physical(packageFile)), '3ea08072e023947e10f183cedd0cd8af8493eb3720dc380553ca1b6b8bb65f3b');
  assert.equal(hash(physical(lockFile)), '4ea835f1f636ec3415c8ee0294cebd705aba112e19dc99d8abe20f1ac69f2506');
  for (const [file, expected] of Object.entries({
    'view/pc-ts/package.json': 'f511e391373e9547b1346c2a9d26dbb812475abff8c5a3390ae2f883d930e999',
    'view/pc-ts/package-lock.json': '13e4cf414219d9d88647a86ebc59dd698908c4640b6b08c1296006e33781e9d5',
    'view/kefu-ts/package.json': 'c3580affc80ef1b01f917d4994276feb90638b9ea1cde4b8239a74779462f3ef',
    'view/kefu-ts/package-lock.json': '733bf892c8f3e3907ed4eb278c2f5c8012588aea27b106a4d69947201212a3d1',
  })) assert.equal(hash(physical(file)), expected, file);
});

test('approved cross-spawn patch binds physical D3 and partition fingerprints without altering reviewed policy', () => {
  const baseline = 'view/uniapp-ts/scripts/d3-advisory-gate.baseline.json';
  const packageFile = 'view/uniapp-ts/package.json', lockFile = 'view/uniapp-ts/package-lock.json';
  const physicalBaseline = JSON.parse(physical(baseline)), priorBaseline = JSON.parse(previous(baseline));
  assert.equal(physicalBaseline.lockSemanticSha256, hash(JSON.stringify(JSON.parse(physical(lockFile)))));
  assert.equal(priorBaseline.lockSemanticSha256, hash(JSON.stringify(JSON.parse(previous(lockFile)))));
  assert.notEqual(physicalBaseline.lockSemanticSha256, priorBaseline.lockSemanticSha256);
  assert.deepEqual(physicalBaseline, { ...priorBaseline, lockSemanticSha256: physicalBaseline.lockSemanticSha256 });
  assert.equal(Object.hasOwn(physicalBaseline.advisories, '1250823'), false);
  const manifestFile = 'view/uniapp-ts/scripts/uni-runtime-ci-partition.json';
  const gateFile = 'view/uniapp-ts/scripts/uni-runtime-ci-partition.cjs';
  const identity = source => ({ bytes: Buffer.byteLength(source), sha256: hash(source),
    gitBlobSha1: createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex') });
  const currentPartition = JSON.parse(physical(manifestFile)), priorPartition = JSON.parse(previous(manifestFile));
  assert.deepEqual(priorPartition.package, identity(previous(packageFile)));
  assert.deepEqual(priorPartition.packageLock, identity(previous(lockFile)));
  assert.deepEqual(currentPartition, { ...priorPartition, package: identity(physical(packageFile)), packageLock: identity(physical(lockFile)) });
  const priorLiteral = `const MANIFEST_SHA='${hash(previous(manifestFile))}';`;
  assert.equal(previous(gateFile).split(priorLiteral).length, 2);
  assert.equal(physical(gateFile), previous(gateFile).replace(priorLiteral, `const MANIFEST_SHA='${hash(physical(manifestFile))}';`));
  assert.equal(hash(physical('view/uniapp-ts/vendor/minimatch-approved-patch-official-source-20261208.json')),
    '0f74ce78432c57b2198c858e108af6be66f87912496f3772b1ed7de1b6752288');
});
