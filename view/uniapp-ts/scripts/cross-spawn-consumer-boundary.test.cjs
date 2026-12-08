'use strict';
// Current exact package provenance and ordinary parent behavior only.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { readFileSync, readdirSync, statSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const H = require('./security-consumer-test-helpers.cjs');
H.denyNetwork();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(readFileSync(join(H.installRoot, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(H.installRoot, 'package-lock.json'), 'utf8'));
const source = join(H.modules, 'cross-spawn');
const parents = [['cross-env', '7.0.3', '^7.0.1'], ['execa', '5.1.1', '^7.0.3']];
const packageJson = join(source, 'package.json');
const ordinaryEnv = { PATH: process.env.PATH || '' };

function verifyOfficialCrossSpawn() {
  const bytes = readFileSync(join(__dirname, '../vendor/cross-spawn-official-source-20261208.json'));
  assert.equal(sha(bytes), 'aead2531a02a67c0e4dd2c2d77b3b34c0df69afca9affed4821adcd09affcb89');
  const receipt = JSON.parse(bytes), pkg = receipt.package;
  assert.equal(receipt.schemaVersion, 1);
  assert.equal(pkg.name, 'cross-spawn');
  assert.equal(pkg.version, '7.1.1');
  assert.equal(pkg.integrity, 'sha512-5C1f5EJPk6MZcJQRmWrfv8T5Vo+9H/OIZTOJdrTAZlmQDeMdmZxMQD6IHJMkvmF253SajbDvJ8UHJy3xjj9tyA==');
  assert.equal(pkg.tarball, 'https://registry.npmjs.org/cross-spawn/-/cross-spawn-7.1.1.tgz');
  assert.equal(pkg.archiveSha256, '362828f7bf26b4140738209c146c9ba65aa9e1ffa9005a289ac9e24b26fc7c05');
  assert.equal(pkg.files.length, 9);
  const found = [];
  const walk = (dir, prefix = '') => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!prefix && entry.name === 'node_modules') continue;
      assert.equal(entry.isSymbolicLink(), false);
      const rel = prefix ? prefix + '/' + entry.name : entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), rel);
      else { assert.equal(entry.isFile(), true); found.push(rel); }
    }
  };
  assert.equal(H.confined(source), source);
  walk(source);
  assert.deepEqual(found.sort(), pkg.files.map(row => row.path).sort());
  const mask = process.env.CINASHOP_SECURITY_INSTALL_UMASK;
  assert.ok(mask === undefined || /^[0-7]{1,3}$/.test(mask));
  const installedMask = mask === undefined ? process.umask() : Number.parseInt(mask, 8);
  for (const row of pkg.files) {
    assert.match(row.path, /^[a-zA-Z0-9_./-]+$/);
    assert.equal(row.path.split('/').includes('..'), false);
    const file = join(source, row.path), actual = readFileSync(file);
    assert.equal(actual.length, row.size, row.path);
    assert.equal(sha(actual), row.sha256, row.path);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, row.mode & ~installedMask, row.path);
  }
  assert.deepEqual(Object.keys(lock.packages).filter(key => key.endsWith('/cross-spawn')), ['node_modules/cross-spawn']);
  const locked = lock.packages['node_modules/cross-spawn'], installed = JSON.parse(readFileSync(packageJson, 'utf8'));
  assert.equal(locked.version, pkg.version); assert.equal(locked.resolved, pkg.tarball); assert.equal(locked.integrity, pkg.integrity);
  assert.equal(installed.name, pkg.name); assert.equal(installed.version, pkg.version);
  const dependencies = { 'path-key': '^3.1.0', 'shebang-command': '^2.0.0', which: '^2.0.1' };
  assert.deepEqual(installed.dependencies, dependencies); assert.deepEqual(locked.dependencies, dependencies);
  assert.equal(manifest.overrides['cross-spawn'], undefined, 'no global dependency override');
  assert.deepEqual(Object.keys(manifest.overrides).filter(key => manifest.overrides[key]?.['cross-spawn'] !== undefined).sort(),
    ['cross-env@7.0.3', 'execa@5.1.1']);
  for (const [name, version, range] of parents) {
    assert.deepEqual(manifest.overrides[name + '@' + version], { 'cross-spawn': '7.1.1' });
    const from = H.from(name), original = JSON.parse(readFileSync(join(H.modules, name, 'package.json'), 'utf8'));
    assert.equal(original.version, version);
    assert.equal(original.dependencies['cross-spawn'], range);
    assert.equal(lock.packages['node_modules/' + name].version, version);
    assert.equal(lock.packages['node_modules/' + name].dependencies['cross-spawn'], range);
    assert.equal(from.resolve('cross-spawn/package.json'), packageJson);
    assert.equal(typeof from('cross-spawn'), 'function');
  }
}

test('official cross-spawn7.1.1 complete physical provenance and exact two-parent lock scope', verifyOfficialCrossSpawn);

test('actual cross-env and Execa parents keep normal process and environment behavior with official cross-spawn', () => {
  const direct = H.from('cross-env')('cross-spawn');
  const child = direct.sync(process.execPath, ['-e', 'process.stdout.write(process.argv[1])', 'ordinary-value'],
    { env: ordinaryEnv, encoding: 'utf8', shell: false, timeout: 5000 });
  assert.equal(child.status, 0); assert.equal(child.stdout, 'ordinary-value');
  const execa = H.from('execa')('./index.js');
  const result = execa.sync(process.execPath, ['-e', 'process.stdout.write(process.argv[1])', 'ordinary-execa'],
    { env: ordinaryEnv, extendEnv: false, timeout: 5000 });
  assert.equal(result.exitCode, 0); assert.equal(result.stdout, 'ordinary-execa');
  const crossEnv = H.from('cross-env')('./src/index.js');
  assert.equal(typeof crossEnv, 'function');
  const crossEnvBin = H.confined(join(H.modules, 'cross-env/src/bin/cross-env.js'));
  const envResult = spawnSync(process.execPath, [crossEnvBin, 'D311_ORDINARY=enabled', process.execPath, '-e',
    'process.stdout.write(process.env.D311_ORDINARY)'], { env: ordinaryEnv, encoding: 'utf8', shell: false, timeout: 5000 });
  assert.equal(envResult.status, 0); assert.equal(envResult.stdout, 'enabled');
});
