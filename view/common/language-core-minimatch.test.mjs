// Run through the existing PC/Kefu toolchain gate from the project directory.
// Resolve each package from its real consumer; no Uni node_modules or cache is used.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const projectRoot = resolve('.'), modules = join(projectRoot, 'node_modules');
const require = createRequire(join(projectRoot, 'package.json'));
const project = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(projectRoot, 'package-lock.json'), 'utf8'));
assert.ok(['cinashop-pc', 'cinashop-kefu-ts'].includes(project.name), 'use the PC or Kefu consumer directory');
const coreManifestPath = require.resolve('@vue/language-core/package.json');
const core = createRequire(coreManifestPath);
const reviewed = {
  minimatch: { version: '11.0.10', integrity: 'sha512-L3/cjhQ5E6lft0VCp/2mO3Ic74RnutKy3rz7iGwp/6w1hKcO262g2rbfacFyw6eBig5OdI0nu5PpuA0/WQs9Tw==' },
  'brace-expansion': { version: '5.0.12', integrity: 'sha512-YovQ3rzhaLMIrDjNDMkNS01tea93qhEhG5xy8f6+R0l+dw3Ki+5sCoIoI942iuLZTHWogWktgwVDhU09iNEimQ==' },
  'balanced-match': { version: '4.0.4', integrity: 'sha512-BLrgEcRTwX2o6gGxGOCNyMvGSp35YofuYzw9h1IMTRmKqttAZZVU67bdb9Pr2vUHA8+j3i2tJfjO6C6+4myGTA==' },
  '@isaacs/nonrecursive-glob-match': { version: '1.1.0', integrity: 'sha512-GPm/Dbvk5RLmhRnxXIa7nTpK0xtl4E0wj0MslsuNiJ1FIROU+2+9lgUC/dgF7Ey4QCWhfEsgxilMRMCdHPfDfw==' },
};
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const confined = path => {
  const inside = relative(modules, path);
  assert.ok(inside && inside !== '..' && !inside.startsWith('..' + sep) && !isAbsolute(inside), 'resolve inside this consumer node_modules');
  return path;
};
function packageFrom(from, name) {
  const entry = confined(from.resolve(name));
  for (let dir = dirname(entry); dir !== modules; dir = dirname(dir)) {
    confined(dir);
    let metadata;
    try { metadata = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    if (metadata.name === name) return { entry, dir, metadata, from: createRequire(join(dir, 'package.json')) };
  }
  throw Error('Actual installed package metadata missing: ' + name);
}
function assertReviewedPackage(pkg, name) {
  const key = relative(projectRoot, pkg.dir).split(sep).join('/');
  const entry = lock.packages[key], expected = reviewed[name];
  assert.ok(entry, 'actual installed package must have its own lock record: ' + key);
  assert.equal(pkg.metadata.name, name);
  assert.equal(pkg.metadata.version, expected.version, name + ' actual installed version');
  assert.equal(entry.version, expected.version, key);
  assert.equal(entry.integrity, expected.integrity, key);
  const shortName = name.split('/').at(-1);
  assert.equal(entry.resolved, `https://registry.npmjs.org/${name}/-/${shortName}-${expected.version}.tgz`, key);
}
function verifyPredecessorReceipt() {
  // The dated predecessor remains an immutable independent official archive receipt.
  const bytes = readFileSync(new URL('../uniapp-ts/vendor/minimatch-official-source-20261101.json', import.meta.url));
  assert.equal(sha256(bytes), '8e6462b8c95ffc933ecce62e0755870e4d61e06006ee5bc8bc882132b71bb5ec');
  const receipt = JSON.parse(bytes), official = receipt.packages['11.0.1'];
  assert.equal(receipt.schemaVersion, 1);
  assert.equal(official.name, 'minimatch');
  assert.equal(official.version, '11.0.1');
  assert.equal(official.integrity, 'sha512-t+Vn6DX4wPCxS23y03C0uhF7S1jpi1GfqPrnlEipCJaA2ykiNbMkVlDutZtmvLfRcUN6R8AYVlzTsQrT4RZoLQ==');
  assert.equal(official.tarball, 'https://registry.npmjs.org/minimatch/-/minimatch-11.0.1.tgz');
  assert.equal(official.archiveSha256, '8e6e370e8cc4d4d0d9e6b041f5ef888dbd9a15b5bdb1957794fe8eef6d60ac62');
  assert.equal(official.files.length, 37);
}
function verifyOfficialPatch(dir, name) {
  // The current package and its required child have a separate full official receipt.
  const bytes = readFileSync(new URL('../uniapp-ts/vendor/minimatch-approved-patch-official-source-20261208.json', import.meta.url));
  assert.equal(sha256(bytes), '0f74ce78432c57b2198c858e108af6be66f87912496f3772b1ed7de1b6752288');
  const receipt = JSON.parse(bytes), expected = reviewed[name];
  assert.equal(receipt.schemaVersion, 1);
  assert.deepEqual(Object.keys(receipt.packages).sort(), ['11.0.10', '@isaacs/nonrecursive-glob-match@1.1.0']);
  const pins = {
    minimatch: ['11.0.10', 'd40cebf4cdc8685dc7d4dad80e9da37e37d40a182d23232a9468062a46304258', 37],
    '@isaacs/nonrecursive-glob-match': ['@isaacs/nonrecursive-glob-match@1.1.0', 'd8eab172188bcaa83b950160fcd7c0b9dc68f44f7c470660e5d7f4c8a437d658', 36],
  };
  const [key, archiveSha256, files] = pins[name];
  const official = receipt.packages[key], short = name.split('/').at(-1);
  assert.equal(official.name, name);
  assert.equal(official.version, expected.version);
  assert.equal(official.integrity, expected.integrity);
  assert.equal(official.tarball, `https://registry.npmjs.org/${name}/-/${short}-${expected.version}.tgz`);
  assert.equal(official.archiveSha256, archiveSha256);
  assert.equal(official.files.length, files);
  const found = [];
  function walk(current, prefix = '') {
    for (const item of readdirSync(current, { withFileTypes: true })) {
      if (!prefix && item.name === 'node_modules') continue;
      const name = prefix ? prefix + '/' + item.name : item.name;
      assert.equal(item.isSymbolicLink(), false, name);
      if (item.isDirectory()) walk(join(current, item.name), name);
      else { assert.equal(item.isFile(), true, name); found.push(name); }
    }
  }
  walk(dir);
  assert.deepEqual(found.sort(), official.files.map(file => file.path).sort(), 'complete official package source file set');
  const mask = process.env.CINASHOP_SECURITY_INSTALL_UMASK;
  assert.ok(mask === undefined || /^[0-7]{1,3}$/.test(mask));
  const installMask = mask === undefined ? process.umask() : Number.parseInt(mask, 8);
  for (const file of official.files) {
    assert.match(file.path, /^[a-zA-Z0-9_./-]+$/);
    assert.equal(file.path.split('/').includes('..'), false);
    const actual = readFileSync(join(dir, file.path));
    assert.equal(actual.length, file.size, file.path);
    assert.equal(sha256(actual), file.sha256, file.path);
    if (process.platform !== 'win32') {
      assert.equal(statSync(join(dir, file.path)).mode & 0o777, file.mode & ~installMask, file.path + ' official file mode');
    }
  }
}

test('actual language-core resolves the exact official minimatch11 source and reviewed dependency closure', () => {
  assert.equal(project.overrides.minimatch, undefined, 'retain the consumer-scoped major override');
  assert.equal(project.overrides['@vue/language-core'].minimatch, '11.0.10');
  assert.equal(JSON.parse(readFileSync(coreManifestPath, 'utf8')).version, '2.2.12');
  assert.equal(JSON.parse(readFileSync(coreManifestPath, 'utf8')).dependencies.minimatch, '^9.0.3', 'do not rewrite the original consumer package');
  assert.equal(lock.packages['node_modules/@vue/language-core'].version, '2.2.12');
  assert.equal(lock.packages['node_modules/vue-tsc'].version, '2.2.12');
  const minimatch = packageFrom(core, 'minimatch');
  const brace = packageFrom(minimatch.from, 'brace-expansion');
  const balanced = packageFrom(brace.from, 'balanced-match');
  const nonrecursive = packageFrom(minimatch.from, '@isaacs/nonrecursive-glob-match');
  for (const [name, pkg] of [['minimatch', minimatch], ['brace-expansion', brace], ['balanced-match', balanced], ['@isaacs/nonrecursive-glob-match', nonrecursive]]) assertReviewedPackage(pkg, name);
  assert.deepEqual(minimatch.metadata.dependencies, { '@isaacs/nonrecursive-glob-match': '^1.1.0', 'brace-expansion': '^5.0.12' });
  assert.deepEqual(minimatch.metadata.engines, { node: '20 || >=22' });
  assert.deepEqual(brace.metadata.dependencies, { 'balanced-match': '^4.0.2' });
  const copies = Object.entries(lock.packages).filter(([path]) => path.endsWith('node_modules/minimatch'));
  assert.deepEqual(copies.map(([key]) => key), ['node_modules/minimatch']);
  assert.equal(minimatch.dir, join(modules, 'minimatch'));
  assert.equal(nonrecursive.dir, join(modules, '@isaacs/nonrecursive-glob-match'));
  assert.deepEqual(Object.keys(lock.packages).filter(key => key.endsWith('/@isaacs/nonrecursive-glob-match')),
    ['node_modules/@isaacs/nonrecursive-glob-match']);
  for (const [path, entry] of copies) {
    assert.equal(entry.version, reviewed.minimatch.version, path + ' must not retain the old vulnerable copy');
    assert.equal(entry.integrity, reviewed.minimatch.integrity, path);
    assert.equal(entry.resolved, 'https://registry.npmjs.org/minimatch/-/minimatch-11.0.10.tgz', path);
  }
  assert.equal(typeof core('minimatch').minimatch, 'function');
  verifyPredecessorReceipt();
  verifyOfficialPatch(minimatch.dir, 'minimatch');
  verifyOfficialPatch(nonrecursive.dir, '@isaacs/nonrecursive-glob-match');
});

test('actual language-core property generation preserves matching and unfiltered named-ABI behavior', () => {
  const CompilerDOM = core('@vue/compiler-dom');
  const { generateElementProps } = core('./lib/codegen/template/elementProps.js');
  const { createTemplateCodegenContext } = core('./lib/codegen/template/context.js');
  const { getDefaultCompilerOptions } = core('./lib/utils/ts.js');
  const { toString } = core('muggle-string');
  const generate = (dataAttributes, htmlAttributes) => {
    const node = CompilerDOM.parse('<Widget data-audit="hidden" keep-kebab="kept" aria-label="aria" />').children[0];
    assert.equal(node.tagType, CompilerDOM.ElementTypes.COMPONENT);
    const options = { edited: false, scriptSetupBindingNames: new Set(),
      vueCompilerOptions: { ...getDefaultCompilerOptions(), dataAttributes, htmlAttributes } };
    const ctx = createTemplateCodegenContext(options);
    return toString([...generateElementProps(options, ctx, node, node.props, true, true, [])]);
  };
  const named = core('minimatch'), original = named.minimatch, calls = [];
  try {
    named.minimatch = (...args) => { calls.push(args.slice(0, 2)); return original(...args); };
    const selected = generate(['data-*'], ['aria-*']);
    assert.doesNotMatch(selected, /dataAudit|data-audit/);
    assert.match(selected, /keepKebab/);
    assert.match(selected, /aria-label/);
    assert.doesNotMatch(selected, /ariaLabel/);
    assert.ok(calls.some(([name, pattern]) => name === 'data-audit' && pattern === 'data-*'));
    assert.ok(calls.some(([name, pattern]) => name === 'aria-label' && pattern === 'aria-*'));
    const unfiltered = generate([], []);
    assert.match(unfiltered, /dataAudit/);
    assert.match(unfiltered, /ariaLabel/);
  } finally { named.minimatch = original; }
});

test('actual consumer minimatch CJS and ESM use the exact patched named API for ordinary matching', async () => {
  const actual = packageFrom(core, 'minimatch');
  assertReviewedPackage(actual, 'minimatch');
  verifyOfficialPatch(actual.dir, 'minimatch');
  const evidence = readFileSync(new URL('../uniapp-ts/vendor/minimatch-11.0.10-protection-observation-20261208.json', import.meta.url));
  assert.equal(sha256(evidence), '605ac81f574bab797be222e7a29f1fb26f13474488e6df3156e3c479df7fbe70');
  const observation = JSON.parse(evidence);
  assert.equal(observation.officialPackage.version, '11.0.10');
  assert.equal(observation.officialPackage.integrity, reviewed.minimatch.integrity);
  assert.equal(observation.officialPackage.tarballSha256, 'd40cebf4cdc8685dc7d4dad80e9da37e37d40a182d23232a9468062a46304258');
  assert.equal(observation.historicalD310Official.head, '9237cba9c7f74426abfabfa538e58af36e88dac6');
  assert.equal(observation.historicalD310Official.run, 48011652127);
  assert.equal(observation.historicalD310Official.observations.length, 3);
  assert.ok(observation.historicalD310Official.observations.every(row => row.errorClass === 'RangeError'));
  // A dated exact official rejection is not a new protective-limit test.
  // Current controls intentionally use only ordinary named-API matching.
  const cjs = core('minimatch');
  const esm = await import(pathToFileURL(join(actual.dir, 'dist/esm/index.js')).href);
  for (const named of [cjs, esm]) {
    assert.equal(typeof named.minimatch, 'function');
    assert.equal(typeof named.Minimatch, 'function');
    const ordinary = new named.Minimatch('src/**/*.{vue,ts}', { optimizationLevel: 2 });
    assert.equal(ordinary.match('src/components/Widget.vue'), true);
    assert.equal(ordinary.match('src/components/Widget.ts'), true);
    assert.equal(ordinary.match('src/components/Widget.css'), false);
    assert.equal(named.minimatch('src/widget.vue', 'src/**/*.vue'), true);
    assert.equal(named.minimatch('src/widget.ts', 'src/**/*.vue'), false);
    assert.equal(named.minimatch('src/.hidden.vue', 'src/**/*.vue'), false);
    assert.equal(named.minimatch('src/.hidden.vue', 'src/**/*.vue', { dot: true }), true);
  }
});
