'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
const { projectReleaseDependencyPredecessor: project } = require('../../../workers-ts/test/helpers/releaseDependencyHistoricalInput.cjs');
const { files } = require('../../../workers-ts/test/fixtures/release-dependencies-20261221.json');
const read = file => readFileSync(resolve(__dirname, '../../..', file), 'utf8');
const previous = file => JSON.parse(project(file, read(file)));
const sha = data => createHash('sha256').update(data).digest('hex');
const apps = ['pc', 'kefu', 'admin', 'supplier'];
const uni = 'view/uniapp-ts/';

test('dependency history admits only exact successor bytes and rejects old, swapped or corrupted files', () => {
  const expected = [
    'workers-ts/package.json',
    'workers-ts/package-lock.json',
    'view/uniapp-ts/scripts/terser-ws-source-continuity.cjs',
    'workers-ts/test/helpers/providerHistoricalInputs.ts',
    'workers-ts/test/enterprise-wechat-migration.test.ts',
    'workers-ts/test/admin-recharge-orders-frontend.test.ts',
    'view/admin-ts/scripts/express-page-runtime.test.cjs',
    'workers-ts/test/helpers/migrationMergeSourceBinding.ts',
    'view/admin-ts/scripts/helpers/express-page-runtime.cjs',
    'workers-ts/test/helpers/kefuProofReaderSourceBinding.ts',
    'workers-ts/test/purchased-label-operations-source-continuity.test.ts',
    'workers-ts/test/product-community-compiler-budget-source-continuity.test.ts',
    'view/admin-ts/scripts/exception-page-runtime.test.cjs',
    'workers-ts/test/helpers/adminReadLegacyEntryHistoricalInput.cjs', ...apps.flatMap(app => ['package.json','package-lock.json'].map(name => 'view/'+app+'-ts/'+name)),
    ...['package-lock.json','scripts/d3-advisory-gate.baseline.json','scripts/d3-advisory-gate.test.cjs',
      'scripts/terser-ws-source-continuity.test.cjs','scripts/uni-runtime-ci-partition.cjs',
      'scripts/uni-runtime-ci-partition.json'].map(path => uni + path)];
  assert.deepEqual(Object.keys(files).sort(), expected.sort());
  for (const file of expected) {
    const live = read(file), old = project(file, live);
    assert.notEqual(old, live);
    assert.equal(sha(old), files[file].previous);
    for (const bad of [old, live+'\n', live.slice(1)]) assert.throws(() => project(file, bad), /complete current source differs/);
  }
});

test('each Web application updates only Vite, including its exact registry tarball and integrity', () => {
  for (const app of apps) {
    const path = 'view/'+app+'-ts/package', pkg = previous(path+'.json'), lock = previous(path+'-lock.json');
    for (const manifest of [pkg, lock.packages['']]) {
      assert.equal(manifest.devDependencies.vite, '^6.4.5');
      manifest.devDependencies.vite = '^6.4.6';
    }
    const vite = lock.packages['node_modules/vite'];
    assert.equal(vite.version, '6.4.5');
    Object.assign(vite, { version:'6.4.6', resolved:'https://registry.npmjs.org/vite/-/vite-6.4.6.tgz',
      integrity:'sha512-RtsraAwEG68idOA6iUOoIpOlcSKROnf815aIq9qHTSrDNpLoBrBa12suyfcEd8qn0xwOVQI1Yhm1GbmTjF600A==' });
    assert.deepEqual(pkg, JSON.parse(read(path+'.json')), app);
    assert.deepEqual(lock, JSON.parse(read(path+'-lock.json')), app);
  }
});

test('only three semver copies, the verified Vite backport and their precise audit and lock identities change', () => {
  const path = uni+'package-lock.json', lock = previous(path), live = read(path);
  const baseline = uni+'scripts/d3-advisory-gate.baseline.json', old = previous(baseline);
  assert.equal(old.lockSemanticSha256, sha(JSON.stringify(lock)));
  for (const prefix of ['','jest-snapshot/node_modules/','make-dir/node_modules/']) {
    const key = 'node_modules/'+prefix+'semver', entry = lock.packages[key];
    assert.equal(entry.version, prefix ? '7.8.5' : '6.3.1');
    entry.version = prefix ? '7.8.6' : '6.3.2';
    entry.resolved = 'https://registry.npmjs.org/semver/-/semver-'+entry.version+'.tgz';
    entry.integrity = prefix ? 'sha512-9lpSSU4Mly3mrtruwLs1eLK6+gzbzqeBFwRNjIjE+9LuDpWdYctrQlQ3ej1Ilgi7gknpsTRnPoLP8DpCHqHIJw=='
      : 'sha512-GYrCADwpu6yV5OAvchkQ27Z5wwMxWAEMg5NNWjyHh/5DboFFqbdbvYNIvZouQpxXyeMPoTOh0vdPYKlf0ZswdQ==';
    assert.equal(JSON.parse(read(uni+key+'/package.json')).version, entry.version);
  }
  const builder = require('./build-vite-safety-backport.cjs');
  const vite = lock.packages['node_modules/vite'];
  assert.equal(vite.version, '5.4.21');
  vite.integrity = builder.integrity(readFileSync(builder.OUTPUT_PATH));
  assert.equal(vite.integrity, 'sha512-DUD8s6G2rSk31ZCPtM4w9TNZ9JkQzvfHgvoCb8QBy8ncYthFIgronzAzI88X9Kn8/yOHR7RRRSmm4/9FoFomJw==');
  assert.deepEqual(JSON.parse(live), lock);
  old.advisories[1253286] = { package: 'vite', url: 'https://github.com/advisories/GHSA-p4f5-76q4-ffq7',
    severity: 'critical', range: '>=4.0.0 <6.4.6', chain: 'vite-toolchain' };
  Object.assign(old.entries.vite, { severity: 'critical', range: '<=6.4.5' });
  old.entries.vite.advisorySources.push(1253286);
  assert.deepEqual(JSON.parse(read(baseline)), { ...old, lockSemanticSha256:sha(JSON.stringify(lock)) });
  const partition = uni+'scripts/uni-runtime-ci-partition.json', runner = uni+'scripts/uni-runtime-ci-partition.cjs';
  const bytes = Buffer.byteLength(live);
  assert.deepEqual(JSON.parse(read(partition)), { ...previous(partition), packageLock:{
    bytes, sha256:sha(live), gitBlobSha1:createHash('sha1').update('blob '+bytes+'\0').update(live).digest('hex') } });
  assert.equal(read(runner), project(runner,read(runner)).replace(sha(project(partition,read(partition))),sha(read(partition))));
});

test('Worker lock changes only the audited mysql2 dependency graph and retains compiler inputs', () => {
  const file = 'workers-ts/package.json', lockFile = 'workers-ts/package-lock.json';
  const pkg = previous(file), lock = previous(lockFile), live = JSON.parse(read(lockFile));
  for (const manifest of [pkg, lock.packages['']]) {
    assert.equal(manifest.devDependencies.mysql2, '3.23.2');
    manifest.devDependencies.mysql2 = '3.27.0';
  }
  assert.deepEqual(JSON.parse(read(file)), pkg);
  for (const [name, version] of [['mysql2', '3.27.0'], ['lru.min', '1.1.5'], ['sql-escaper', '1.10.5']]) {
    const key = 'node_modules/' + name, entry = live.packages[key];
    assert.equal(entry.version, version);
    assert.equal(entry.resolved, 'https://registry.npmjs.org/' + name + '/-/' + name + '-' + version + '.tgz');
    lock.packages[key] = entry;
  }
  assert.equal(live.packages['node_modules/mysql2'].integrity,
    'sha512-KpQtTHxL5zxnAgkxeTGxqD7IJozLIXleWLXw814ic07jY/+1N6r2CFjdvzdwGmN8hmKRbkFzWSPigEhpubliLw==');
  for (const name of ['denque', 'named-placeholders']) {
    assert.equal(lock.packages['node_modules/' + name].devOptional, true);
    delete lock.packages['node_modules/' + name];
  }
  assert.deepEqual(live, lock);
});
