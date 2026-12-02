import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureOriginalResolution, snapshotOriginalOptions, assertIsolatedOriginalOutput } from './native-original-resolution-capture.mjs';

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
  assert.equal(result.schema, 'original-resolution-capture/v1');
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
