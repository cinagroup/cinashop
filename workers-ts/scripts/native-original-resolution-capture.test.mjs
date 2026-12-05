import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureOriginalResolution, originalCacheWitnessReader, snapshotOriginalOptions, assertIsolatedOriginalOutput, verifyOriginalSourceRedirects } from './native-original-resolution-capture.mjs';

import { parseResolutionTrace } from './native-resolution-compare.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const limits = { maxRoots: 4, maxFiles: 200, maxEdges: 500, maxFileBytes: 4 * 1024 * 1024,
  maxSourceBytes: 32 * 1024 * 1024, maxOutputBytes: 4 * 1024 * 1024 };
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'original-resolution-tiny-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'types', 'local'), { recursive: true });
  writeFileSync(join(root, 'types', 'local', 'index.d.ts'), 'declare const syntheticAmbient: string;\n');
  writeFileSync(join(root, 'base.json'), JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext',
    moduleResolution: 'Bundler', strict: true, skipLibCheck: true, types: ['local'], typeRoots: ['./types'] } }));
  writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ extends: './base.json', files: ['main.ts', 'dep.ts'] }));
  writeFileSync(join(root, 'main.ts'), "import dep = require('./dep.js');\nimport {value} from './dep.js';\nimport {missing} from './absent.js';\nvoid dep; void value; void missing;\n");
  writeFileSync(join(root, 'dep.ts'), 'export const value = 1;\n');
  return { root, configPath: join(root, 'tsconfig.json') };
}

test('tiny real TS5 program records distinct raw import modes and unresolved identities', t => {
  const { configPath, root } = fixture(t);
  const result = captureOriginalResolution({ ts, configPath, limits, compilerIdentity: { fixture: true } });
  assert.equal(result.schema, 'original-resolution-capture/v2');
  assert.deepEqual(result.sourceRedirects, { schema: 'original-source-redirects/v1', redirects: [], targets: [] });
  assert.deepEqual(result.roots, [join(root, 'dep.ts'), join(root, 'main.ts')]);
  assert.deepEqual(result.explicitTypes, ['local']);
  assert.deepEqual(result.configSources.map(x => x.path).sort(), [join(root, 'base.json'), configPath]);
  assert.equal(result.options.configFile.enumerable, false);
  assert.equal(result.options.configFile.value.kind, 'configSourceFile');
  const pair = result.edges.filter(e => e.from === join(root, 'main.ts') && e.request === './dep.js');
  assert.equal(pair.length, 2);
  assert.deepEqual(pair.map(e => e.rawMode).sort((a, b) => a - b), [ts.ModuleKind.CommonJS, ts.ModuleKind.ESNext]);
  assert.ok(pair.every(e => e.rawModeDefined && e.resolved.resolvedFileName === join(root, 'dep.ts')));
  const missing = result.edges.find(e => e.from === join(root, 'main.ts') && e.request === './absent.js');
  assert.ok(missing); assert.equal(missing.resolved, null);
  assert.equal(result.ambient.length, 1); assert.equal(result.ambient[0].request, 'local');
  assert.equal(result.ambient[0].resolved.resolvedFileName, join(root, 'types', 'local', 'index.d.ts'));
  for (const entry of [...result.edges, ...result.ambient]) {
    assert.equal(typeof entry.rawModeDefined, 'boolean');
    if (!entry.rawModeDefined) assert.equal(entry.rawMode, null);
  }
  assert.ok(result.files.some(file => file.path === join(root, 'main.ts') && file.sha256.length === 64));
});

test('binds both modes of a cached declaration to real TS5 uses and uncached targets', t => {
  const { root, configPath } = fixture(t);
  const seed = join(root, 'seed.ts'), main = join(root, 'main.ts'), dep = join(root, 'dep.ts');
  const ambient = join(root, 'types/local/index.d.ts');
  writeFileSync(seed, "import {value} from './dep.js'; void value;\n");
  writeFileSync(configPath, JSON.stringify({ extends: './base.json', compilerOptions: { noLib: true }, files: ['seed.ts', 'main.ts'] }));
  const report = captureOriginalResolution({ ts, configPath, limits });
  const options = ts.getParsedCommandLineOfConfigFile(configPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: assert.fail }).options;
  const reader = originalCacheWitnessReader(ts, options, report);
  const uses = reader(main, './dep.js');
  assert.deepEqual(uses, [
    { mode: 'CJS', conditions: "'require', 'types'", resolved: dep, packageId: null },
    { mode: 'CJS', conditions: "'import', 'types'", resolved: dep, packageId: null },
  ]);
  const output = execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', configPath,
    '--listFilesOnly', '--traceResolution', '--noEmit', '--pretty', 'false'], { encoding: 'utf8', maxBuffer: 1024 * 1024 });
  const inputs = { captureComplete: true, repoRoot: root, compilerLibRoot: root, rootFiles: [seed, main],
    ambientFiles: [ambient], ambientOrigins: [join(root, '__inferred type names__.ts')], ambientRequestMap: { local: 'local' } };
  assert.throws(() => parseResolutionTrace(output, inputs), /2 mode candidates/);
  const trace = parseResolutionTrace(output, { ...inputs, originalCacheWitness: reader });
  assert.deepEqual(trace.cacheWitnessGroups, [[main, './dep.js']]);
  const recorded = trace.edges.filter(edge => edge.from === main && edge.request === './dep.js');
  assert.deepEqual(recorded.map(edge => edge.conditions).sort(), uses.map(use => use.conditions).sort());

  const rejected = replacement => assert.throws(() => parseResolutionTrace(output,
    { ...inputs, originalCacheWitness: () => replacement }), /ambiguous cached resolution|cached import sequence differs/);
  rejected([...uses].reverse());
  rejected([...uses, uses[1]]);
  rejected(uses.map(use => ({ ...use, packageId: 'wrong@1.0.0' })));
  rejected(uses.map(use => ({ ...use, resolved: join(root, 'different.ts') })));
  const wrongMode = structuredClone(report);
  for (const row of wrongMode.edges.filter(edge => edge.from === main && edge.request === './dep.js')) row.firstUseIndex = 0;
  assert.throws(() => originalCacheWitnessReader(ts, options, wrongMode)(main, './dep.js'), /source order missing/);
  writeFileSync(main, 'export {};\n');
  assert.throws(() => originalCacheWitnessReader(ts, options, report)(main, './dep.js'), /source bytes differ/);
});

test('bounds and explicit ambient policy fail closed on tiny input', t => {
  const { configPath } = fixture(t);
  assert.throws(() => captureOriginalResolution({ ts, configPath, limits: { ...limits, maxEdges: 1 } }), /edge budget exceeded/);
  assert.throws(() => captureOriginalResolution({ ts, configPath, limits: { ...limits, maxRoots: 1 } }), /excessive roots/);
  assert.throws(() => captureOriginalResolution({ ts, configPath, limits: { ...limits, maxFiles: 20_001 } }), /invalid maxFiles/);
});

test('unknown raw mode and missing internal API fail closed', t => {
  const { configPath } = fixture(t);
  const wrap = change => ({ ...ts, createProgram(...args) {
    const program = ts.createProgram(...args); change(program); return program;
  } });
  const unknown = wrap(program => { program.forEachResolvedModule = cb => cb({ resolvedModule: undefined }, 'x', 12345, configPath); });
  assert.throws(() => captureOriginalResolution({ ts: unknown, configPath, limits }), /unknown resolution mode/);
  const missing = wrap(program => { program.forEachResolvedModule = undefined; });
  assert.throws(() => captureOriginalResolution({ ts: missing, configPath, limits }), /internal API missing/);
  const nullAmbient = wrap(program => { program.getAutomaticTypeDirectiveResolutions = () => ({
    forEach(callback) { callback({ resolvedTypeReferenceDirective: null }, 'local', undefined); },
  }); });
  assert.throws(() => captureOriginalResolution({ ts: nullAmbient, configPath, limits }), /invalid resolved ambient identity/);
});

test('option snapshot preserves non-enumerable data and distinguishes undefined from missing', t => {
  const { configPath } = fixture(t);
  const options = { strict: true, explicitUndefined: undefined };
  Object.defineProperty(options, 'hidden', { value: 7, enumerable: false });
  Object.defineProperty(options, 'configFile', { value: { fileName: configPath, text: 'fixture' }, enumerable: false });
  const result = snapshotOriginalOptions(options, configPath);
  assert.equal(result.strict.value, true);
  assert.equal(result.hidden.enumerable, false);
  assert.deepEqual(result.explicitUndefined.value, { kind: 'undefined' });
  assert.equal(result.configFile.value.kind, 'configSourceFile');
  assert.throws(() => snapshotOriginalOptions({ get unsafe() { return 1; } }, configPath), /accessor/);
});


test('original API output path policy rejects ancestor, descendant and workspace output', () => {
  assert.doesNotThrow(() => assertIsolatedOriginalOutput('/ci/work/repo', '/ci/temp', '/ci/temp/capture'));
  for (const [repo, temp, output] of [
    ['/ci/work/repo', '/ci/work', '/ci/work/repo'],
    ['/ci/work/repo', '/ci/work/repo/temp', '/ci/work/repo/temp'],
    ['/ci/work/repo', '/ci/work/repo', '/ci/work/repo'],
    ['/ci/work/repo', '/ci/temp', '/ci/work/repo'],
  ]) assert.throws(() => assertIsolatedOriginalOutput(repo, temp, output), /overlaps|outside isolated/);
});

test('tiny real TS5 program preserves duplicate package SourceFile redirects and the independent target map', t => {
  const { root, configPath } = fixture(t);
  const declaration = 'export interface Value { readonly name: string }\n';
  for (const name of ['a', 'b']) {
    const dir = join(root, name, 'node_modules', 'shared-fixture');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'shared-fixture', version: '1.0.0', types: 'index.d.ts' }));
    writeFileSync(join(dir, 'index.d.ts'), declaration);
    writeFileSync(join(root, name, 'main.ts'), "import type {Value} from 'shared-fixture'; export const value: Value = {name: 'tiny'};\n");
  }
  writeFileSync(configPath, JSON.stringify({ extends: './base.json', files: ['a/main.ts', 'b/main.ts'] }));
  const result = captureOriginalResolution({ ts, configPath, limits });
  const target = join(root, 'a/node_modules/shared-fixture/index.d.ts');
  const duplicate = join(root, 'b/node_modules/shared-fixture/index.d.ts');
  assert.ok(result.files.some(file => file.path === target));
  assert.ok(result.files.some(file => file.path === duplicate));
  const observation = result.sourceRedirects;
  assert.equal(observation.redirects.length, 1);
  assert.deepEqual(observation.targets, [{ targetSourcePath: target, aliases: [duplicate] }]);
  const row = observation.redirects[0];
  assert.equal(row.path, duplicate); assert.equal(row.sourcePath, duplicate);
  assert.equal(row.target, target); assert.equal(row.targetSourcePath, target);
  assert.equal(row.unredirectedPath, duplicate);
  assert.equal(row.targetTextSha256, row.unredirectedTextSha256);
  assert.equal(row.targetObjectInProgram, true); assert.equal(row.unredirectedObjectInProgram, false);
  assert.equal(verifyOriginalSourceRedirects(observation, result.files), 1);
  // Internal Path and fileName remain separate observations. Project-reference
  // redirects can make them differ even on a case-sensitive Linux host.
  const distinct = structuredClone(observation), distinctFiles = structuredClone(result.files);
  const internalTarget = join(root, 'reference-input/target.d.ts'), internalAlias = join(root, 'reference-input/alias.d.ts');
  distinctFiles.find(file => file.path === target).sourcePath = internalTarget;
  distinctFiles.find(file => file.path === duplicate).sourcePath = internalAlias;
  distinct.redirects[0].sourcePath = internalAlias; distinct.redirects[0].targetSourcePath = internalTarget;
  distinct.targets[0].targetSourcePath = internalTarget;
  assert.equal(verifyOriginalSourceRedirects(distinct, distinctFiles), 1);
  for (const change of [
    v => { v.redirects[0].target = '/foreign/source.d.ts'; },
    v => { v.redirects[0].sourcePath = '/foreign/source.d.ts'; },
    v => { v.targets[0].aliases = []; },
    v => { v.targets.push(v.targets[0]); },
    v => { v.redirects[0].unredirectedObjectInProgram = true; },
    v => { v.redirects[0].unredirectedTextSha256 = '0'.repeat(64); },
    v => { v.redirects[0].targetTextSha256 = v.redirects[0].unredirectedTextSha256 = '0'.repeat(64); },
  ]) {
    const changed = structuredClone(observation); change(changed);
    assert.throws(() => verifyOriginalSourceRedirects(changed, result.files), /source redirect observation differs/);
  }
  // A package ID never waives a physical byte difference at an alias path.
  writeFileSync(duplicate, declaration + 'export declare const different: number;\n');
  assert.throws(() => captureOriginalResolution({ ts, configPath, limits }), /source changed or was not observed/);
});

test('missing original redirect map fails closed on tiny input', t => {
  const { configPath } = fixture(t);
  const withoutMap = { ...ts, createProgram(...args) {
    const program = ts.createProgram(...args); program.redirectTargetsMap = undefined; return program;
  } };
  assert.throws(() => captureOriginalResolution({ ts: withoutMap, configPath, limits }), /pinned source redirect API missing/);
});

test('trusted observer sees the same complete tiny Program and cannot change input options', t => {
  const f = fixture(t); let observed = [];
  const report = captureOriginalResolution({ ts, configPath: f.configPath, limits, observeProgram(program) {
    observed = program.getSourceFiles().map(source => source.fileName);
    assert.equal(program.getRootFileNames().length, 2);
  } });
  assert.deepEqual([...observed].sort(), report.files.map(file => file.path).sort());
  assert.throws(() => captureOriginalResolution({ ts, configPath: f.configPath, limits,
    observeProgram(program) { program.getCompilerOptions().strict = false; } }), /observer changed input identity/);
  assert.throws(() => captureOriginalResolution({ ts, configPath: f.configPath, limits,
    observeProgram(program) { program.getRootFileNames().push('/foreign/root.ts'); } }), /observer changed input identity/);
});
