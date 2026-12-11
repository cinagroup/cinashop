'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { isMinimatchPatchSource, projectD310MinimatchPatchPredecessor: projectMinimatchPatchPredecessor } = require('./minimatch-patch-source-continuity.cjs');
const { projectCrossSpawnCompatibilityPredecessor } = require('./cross-spawn-compat-source-continuity.cjs');
const { projectLegacyBrowserEntryHistoricalInput } = require('../../../workers-ts/test/helpers/legacyBrowserEntryHistoricalInput.cjs');
const { projectD301TerserWsPredecessor } = require('./terser-ws-source-continuity.cjs');
const root = resolve(__dirname, '../../..');
const hash = value => createHash('sha256').update(value).digest('hex');
// These existing D310 tests keep their exactly reviewed current-at-D310
// source images; the exact D313 and D311 successor checks precede that leaf.
const physical = file => projectCrossSpawnCompatibilityPredecessor(file,
  projectLegacyBrowserEntryHistoricalInput(file, readFileSync(resolve(root, file), 'utf8')));
const previous = file => projectMinimatchPatchPredecessor(file, physical(file));
// Independent SHA256 values of the complete actual sources in D309 11e0d7e0.
const predecessorHashes = {
  'view/common/language-core-minimatch.test.mjs': '975486c0578aec3a0ea44c042d6a8c3e8c5a9fb5290047a2764210f227649eaa',
  'view/kefu-ts/package-lock.json': '72987fa8c3694ecba9fc73fa9958f44153cbc4f3508752230eb74762cfaed5e5',
  'view/kefu-ts/package.json': '920533940e6692e3ec86b6c7746a60f0a23d9c8078479393888e2790b0b140c0',
  'view/pc-ts/package-lock.json': 'f3942b09397cbc1af936385b43076ccc01318017295df5e459545b1953e84006',
  'view/pc-ts/package.json': '61d966fc1a0227e458d15b804e9ec03591d421f6ea31543141befc3dfc4b3895',
  'view/uniapp-ts/package-lock.json': 'c677671514769461c6c770194ec093168453c21aba24c09be389eb949eb0b3fe',
  'view/uniapp-ts/package.json': '8dadbccf7ae03c8b040267766eceb0dadcc9bb30cf29506db439790619273555',
  'view/uniapp-ts/scripts/d3-advisory-gate.baseline.json': 'd8b35515086c9c95274900d9a91674487b946de5027296e868c146743211388e',
  'view/uniapp-ts/scripts/d3-advisory-gate.test.cjs': 'b2c7c605d185d4865cddb1586049c29003825c027d86c5d533934d4a836ec871',
  'view/uniapp-ts/scripts/minimatch-consumer-boundary.test.cjs': 'eba5824a3a34cf5dfecdfb78253c421ef8e517cf8ccd645e663171605ab8155d',
  'view/uniapp-ts/scripts/terser-ws-source-continuity.cjs': 'fed8d126a601495c1333852ba7d21179378fccff160c7e475c9966631054306a',
  'view/uniapp-ts/scripts/uni-runtime-ci-partition.cjs': '23d1969ec31bd7a0fa51e0757a2468700a0fad8d053a0042b3520f473770da11',
  'view/uniapp-ts/scripts/uni-runtime-ci-partition.json': '7c61e301e73aaa8a6bea4f15d98aa62a92ea0759699db84ea7c3eec431dbe9dc',
  'workers-ts/test/admin-read-legacy-entry-source-continuity.test.ts': 'ee83b2d57637713e8a8ee6b85b376829ff722822a941c512703e758e425ea1be',
  'workers-ts/test/helpers/adminReadLegacyEntryHistoricalInput.cjs': 'f75cc3c658bfa4f509bb0a03fc744653c5af24142ccbbe323be4a56a46c7498b',
  'workers-ts/test/helpers/approvedDependencySourceBinding.ts': 'c9afeedd3600e74263f3a87ab226279badc9bf0fd31eb00b5b8e9fcc4f5d38e0',
  'workers-ts/test/helpers/currentProviderReaderSourceBinding.ts': '3161c031afa64d9654d2db5ec9d120657cc2a9b1bb105d68e2edcf0df3dbb9cb',
  'workers-ts/test/helpers/currentProviderTransportSourceContinuity.ts': '1a2b649730da20cc2a11cf1b7a6666dd46852f3213366037684e0e7733111c09',
  'workers-ts/test/helpers/rechargeRefundSourceContinuity.ts': 'f47db7641ad6ac809995058ad89ab012da39d7ebb9be2372896ea78211db313f',
  'workers-ts/test/legacy-news-list-theme-host-correction-source.test.ts': '9b3b821bc657a5324e23611501aedcc76cb140acccce131ccd302e72e1459f9d',
  'workers-ts/test/pc-projection-author-historical-inputs.test.ts': 'd25618a01c9a7ce2fecf270cb5e684cf388d177ae3b2d33cedb30c5ed0604d5f',
  'workers-ts/test/post-merge-source-binding.test.ts': 'b6b462d60fa2bd16724fabe6ba49e4692129b72172ae5b19afdf264b41408f38',
};

test('approved minimatch patch retains every complete D309 source image and rejects source drift', () => {
  for (const [file, expected] of Object.entries(predecessorHashes)) {
    const current = physical(file), predecessor = previous(file);
    assert.equal(isMinimatchPatchSource(file), true, file);
    assert.notEqual(hash(current), expected, file);
    assert.equal(hash(predecessor), expected, file);
    assert.throws(() => projectMinimatchPatchPredecessor(file, current + '\n'), /complete current source differs/);
    assert.throws(() => projectMinimatchPatchPredecessor(file, predecessor), /complete current source differs/);
  }
  const unrelated = 'workers-ts/tsconfig.json';
  assert.equal(isMinimatchPatchSource(unrelated), false);
  assert.equal(projectMinimatchPatchPredecessor(unrelated, physical(unrelated)), physical(unrelated));
});

test('approved minimatch patch changes only five named-consumer lock copies and their required child', () => {
  const mmIntegrity = 'sha512-L3/cjhQ5E6lft0VCp/2mO3Ic74RnutKy3rz7iGwp/6w1hKcO262g2rbfacFyw6eBig5OdI0nu5PpuA0/WQs9Tw==';
  const childIntegrity = 'sha512-GPm/Dbvk5RLmhRnxXIa7nTpK0xtl4E0wj0MslsuNiJ1FIROU+2+9lgUC/dgF7Ey4QCWhfEsgxilMRMCdHPfDfw==';
  for (const app of ['pc-ts', 'kefu-ts', 'uniapp-ts']) {
    const uni = app === 'uniapp-ts', prefix = `view/${app}/`;
    const manifest = JSON.parse(previous(prefix + 'package.json'));
    const owners = uni ? ['@vue/language-core', 'unplugin-auto-import'] : ['@vue/language-core'];
    for (const owner of owners) {
      assert.equal(manifest.overrides[owner].minimatch, '11.0.1');
      manifest.overrides[owner].minimatch = '11.0.10';
    }
    assert.deepEqual(JSON.parse(physical(prefix + 'package.json')), manifest, app + ' exact manifest delta');
    const old = JSON.parse(previous(prefix + 'package-lock.json'));
    const copies = uni ? ['node_modules/@dcloudio/uni-cli-shared/node_modules/minimatch',
      'node_modules/@dcloudio/vite-plugin-uni/node_modules/minimatch',
      'node_modules/@vue/language-core/node_modules/minimatch'] : ['node_modules/minimatch'];
    assert.deepEqual(Object.keys(old.packages).filter(name => name.endsWith('/minimatch')).sort(),
      (uni ? [...copies, 'node_modules/minimatch'] : copies).sort());
    if (uni) assert.equal(old.packages['node_modules/minimatch'].version, '3.1.5');
    for (const key of copies) {
      const item = old.packages[key];
      assert.equal(item.version, '11.0.1', key);
      assert.equal(item.dependencies['@isaacs/nonrecursive-glob-match'], '^1.0.1', key);
      assert.equal(item.engines.node, '18 || 20 || >=22', key);
      item.version = '11.0.10';
      item.resolved = 'https://registry.npmjs.org/minimatch/-/minimatch-11.0.10.tgz';
      item.integrity = mmIntegrity;
      item.dependencies['@isaacs/nonrecursive-glob-match'] = '^1.1.0';
      item.engines.node = '20 || >=22';
    }
    const child = 'node_modules/@isaacs/nonrecursive-glob-match';
    assert.deepEqual(Object.keys(old.packages).filter(name => name.endsWith('/@isaacs/nonrecursive-glob-match')), [child]);
    assert.equal(old.packages[child].version, '1.0.3');
    old.packages[child].version = '1.1.0';
    old.packages[child].resolved = 'https://registry.npmjs.org/@isaacs/nonrecursive-glob-match/-/nonrecursive-glob-match-1.1.0.tgz';
    old.packages[child].integrity = childIntegrity;
    assert.deepEqual(JSON.parse(physical(prefix + 'package-lock.json')), old, app + ' exact whole-lock delta');
  }
});

test('approved minimatch patch binds the physical audit lock without changing any advisory decision', () => {
  const baselineFile = 'view/uniapp-ts/scripts/d3-advisory-gate.baseline.json';
  const lockFile = 'view/uniapp-ts/package-lock.json';
  const current = JSON.parse(physical(baselineFile)), old = JSON.parse(previous(baselineFile));
  assert.equal(current.lockSemanticSha256, hash(JSON.stringify(JSON.parse(physical(lockFile)))));
  assert.equal(old.lockSemanticSha256, hash(JSON.stringify(JSON.parse(previous(lockFile)))));
  assert.notEqual(current.lockSemanticSha256, old.lockSemanticSha256);
  assert.deepEqual(current, { ...old, lockSemanticSha256: current.lockSemanticSha256 });
  const priorTerser = projectD301TerserWsPredecessor(baselineFile, previous(baselineFile));
  assert.equal(hash(priorTerser), '3f9c818060156a52217a9ec917cab9f26ad0825c3146e88e38572966b52c002b');
  assert.equal(hash(projectD301TerserWsPredecessor(lockFile, previous(lockFile))),
    '781507e6d3f23f0597807fe02c2bed99c458522ae1d4763d37720caed3808d13');
  assert.equal(hash(physical('view/uniapp-ts/vendor/minimatch-official-source-20261101.json')),
    '8e6462b8c95ffc933ecce62e0755870e4d61e06006ee5bc8bc882132b71bb5ec');
  // The mandatory physical partition guard binds the same approved current
  // package/lock inputs, preserving every command and all seven group ranges.
  const manifestFile = 'view/uniapp-ts/scripts/uni-runtime-ci-partition.json';
  const gateFile = 'view/uniapp-ts/scripts/uni-runtime-ci-partition.cjs';
  const packageFile = 'view/uniapp-ts/package.json';
  const identity = source => ({ bytes: Buffer.byteLength(source), sha256: hash(source),
    gitBlobSha1: createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex') });
  const currentPartition = JSON.parse(physical(manifestFile)), oldPartition = JSON.parse(previous(manifestFile));
  assert.deepEqual(oldPartition.package, identity(previous(packageFile)));
  assert.deepEqual(oldPartition.packageLock, identity(previous(lockFile)));
  assert.deepEqual(currentPartition, { ...oldPartition, package: identity(physical(packageFile)), packageLock: identity(physical(lockFile)) });
  const oldManifestSha = hash(previous(manifestFile)), currentManifestSha = hash(physical(manifestFile));
  const oldLiteral = `const MANIFEST_SHA='${oldManifestSha}';`;
  assert.equal(previous(gateFile).split(oldLiteral).length, 2);
  assert.equal(physical(gateFile), previous(gateFile).replace(oldLiteral, `const MANIFEST_SHA='${currentManifestSha}';`));
});
