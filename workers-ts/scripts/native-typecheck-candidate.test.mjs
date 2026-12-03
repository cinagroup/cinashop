import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compareCapturedResolution, prepareCandidateConfigs, verifyOriginalApiReport } from './native-typecheck-candidate.mjs';
import { createHash } from 'node:crypto';
import './native-original-resolution-capture.test.mjs';
import './original-typecheck-partition.test.mjs';
import './original-typecheck-pilot.test.mjs';
import './original-typecheck-aggregate.test.mjs';
import { captureOriginalResolution, snapshotOriginalOptions } from './native-original-resolution-capture.mjs';
import { captureResolutionProcess } from './native-resolution-process.mjs';
import './native-resolution-compare.test.mjs';
import './native-resolution-process.test.mjs';

const ts5 = createRequire(import.meta.url)('typescript');
test('compares standard library bytes by relative path while preserving project identity', () => {
  function capture(root, libraryText) {
    const files = [{ path: join(root, 'lib.es2022.regexp.d.ts'), category: 'compiler-library' },
      { path: '/repo/source.ts', category: 'project' }];
    return { complete: true, repoRoot: '/repo', compilerLibRoot: root, files, edges: [], ambientModules: [],
      fileEvidence: files.map(file => {
        const text = file.category === 'project' ? 'export const source = 1;' : libraryText;
        return { ...file, realpath: file.path, bytes: Buffer.byteLength(text),
          sha256: createHash('sha256').update(text).digest('hex') };
      }) };
  }
  const left = capture('/original/lib', 'type T = 1;'), right = capture('/native/lib', 'type T = 1;');
  assert.equal(compareCapturedResolution(left, right).equal, true);
  const changed = compareCapturedResolution(left, capture('/native/lib', 'type T = 2;'));
  assert.equal(changed.projectEqual, true);
  assert.equal(changed.libraryContentEqual, false);
  assert.equal(changed.equal, false);
  assert.deepEqual(changed.mismatches.libraryFiles, { leftOnly: [], rightOnly: [] });
  assert.equal(changed.mismatches.libraryContents.leftOnly[0].path, 'lib.es2022.regexp.d.ts');
  assert.notEqual(changed.mismatches.libraryContents.leftOnly[0].sha256,
    changed.mismatches.libraryContents.rightOnly[0].sha256);
  right.fileEvidence.pop();
  assert.throws(() => compareCapturedResolution(left, right), /missing resolution file evidence/);
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'native-type-config-'));
  const worker = join(root, 'worker'), front = join(root, 'front');
  for (const dir of [join(worker, 'src'), join(worker, 'runtime'), join(front, 'src'),
    join(worker, 'node_modules', '@types', 'fixture-ambient'), join(worker, 'node_modules', '@types', 'intruder')]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(worker, 'src', 'a.ts'), 'export const a = 1;\n');
  writeFileSync(join(worker, 'src', 'excluded.ts'), 'export const excluded = 1;\n');
  writeFileSync(join(worker, 'runtime', 'r.ts'), 'export const r = 1;\n');
  writeFileSync(join(front, 'src', 'b.ts'), 'export const b = 1;\n');
  writeFileSync(join(worker, 'node_modules', '@types', 'fixture-ambient', 'index.d.ts'), 'declare const fixtureAmbient: string;\n');
  writeFileSync(join(worker, 'node_modules', '@types', 'intruder', 'index.d.ts'), 'declare const intruder: string;\n');
  const shared = { compilerOptions: { strict: true, noUnusedLocals: true, noUnusedParameters: true,
    noImplicitOverride: true, noFallthroughCasesInSwitch: true, skipLibCheck: true,
    target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', types: ['fixture-ambient'], baseUrl: '.',
    paths: { '@/*': ['src/*'], '*': ['fallback/*'] } } };
  writeFileSync(join(worker, 'base.json'), JSON.stringify(shared));
  const unit = join(worker, 'unit.json'), runtime = join(worker, 'runtime.json');
  writeFileSync(unit, JSON.stringify({ extends: './base.json', include: ['src/**/*.ts', '../front/src/**/*.ts'], exclude: ['src/excluded.ts'] }));
  writeFileSync(runtime, JSON.stringify({ extends: './base.json', include: ['runtime/**/*.ts'], exclude: ['src/**/*.ts'] }));
  return { root, worker, unit, runtime, output: join(root, 'output'), dispose: () => rmSync(root, { recursive: true, force: true }) };
}
const args = f => ({ unitConfig: f.unit, runtimeConfig: f.runtime, outputDir: f.output, repoRoot: f.root });

test('projects complete roots and preserves an existing catch-all without extra baseUrl fallback', () => {
  const f = fixture();
  try {
    const result = prepareCandidateConfigs(args(f), ts5);
    assert.deepEqual(result.map(x => x.roots), [2, 1]);
    const unit = JSON.parse(readFileSync(result[0].config, 'utf8'));
    const runtime = JSON.parse(readFileSync(result[1].config, 'utf8'));
    assert.equal(unit.extends, f.unit);
    assert.equal(runtime.extends, f.runtime);
    assert.deepEqual(Object.keys(unit.compilerOptions), ['baseUrl', 'paths', 'rootDir', 'types']);
    assert.equal(unit.compilerOptions.baseUrl, null);
    assert.equal(unit.compilerOptions.rootDir, f.root);
    assert.deepEqual(unit.compilerOptions.paths['@/*'], [resolve(f.worker, 'src/*')]);
    assert.deepEqual(unit.compilerOptions.paths['*'], [resolve(f.worker, 'fallback/*')]);
    const expectedAmbient = resolve(f.worker, 'node_modules/@types/fixture-ambient/index.d.ts');
    assert.deepEqual(unit.compilerOptions.types, [expectedAmbient]);
    assert.deepEqual(result[0].ambientTypes, [{ requested: 'fixture-ambient', original: expectedAmbient, candidate: expectedAmbient }]);
    assert.equal(result[0].rootsSha256, result[0].originalRootsSha256);
    assert.deepEqual(runtime.compilerOptions, unit.compilerOptions);
    assert.throws(() => prepareCandidateConfigs(args(f), ts5)); // Never overwrite an existing candidate.
  } finally { f.dispose(); }
});

test('adds baseUrl fallback only when the original has no catch-all paths pattern', () => {
  const f = fixture();
  try {
    const base = join(f.worker, 'base.json');
    const config = JSON.parse(readFileSync(base, 'utf8'));
    delete config.compilerOptions.paths['*'];
    writeFileSync(base, JSON.stringify(config));
    const [result] = prepareCandidateConfigs(args(f), ts5);
    const candidate = JSON.parse(readFileSync(result.config, 'utf8'));
    assert.deepEqual(candidate.compilerOptions.paths['*'], [resolve(f.worker, '*')]);
    assert.deepEqual(candidate.compilerOptions.paths['@/*'], [resolve(f.worker, 'src/*')]);
  } finally { f.dispose(); }
});

for (const mutation of ['root set', 'strict option', 'ambient types']) {
  test(`rejects a candidate whose ${mutation} differs from its original`, () => {
    const f = fixture();
    try {
      const fake = { ...ts5, getParsedCommandLineOfConfigFile(file, ...rest) {
        const parsed = ts5.getParsedCommandLineOfConfigFile(file, ...rest);
        if (parsed && file.endsWith('unit.candidate.json')) {
          if (mutation === 'root set') parsed.fileNames = parsed.fileNames.slice(1);
          if (mutation === 'strict option') parsed.options.strict = false;
          if (mutation === 'ambient types') parsed.options.types = [...parsed.options.types, resolve(f.worker, 'node_modules/@types/intruder/index.d.ts')];
        }
        return parsed;
      } };
      assert.throws(() => prepareCandidateConfigs(args(f), fake), /candidate (root set|compiler options|path projection) differ/);
    } finally { f.dispose(); }
  });
}

test('rejects missing original baseUrl instead of inventing a resolution policy', () => {
  const f = fixture();
  try {
    const base = join(f.worker, 'base.json');
    const config = JSON.parse(readFileSync(base, 'utf8'));
    delete config.compilerOptions.baseUrl;
    writeFileSync(base, JSON.stringify(config));
    assert.throws(() => prepareCandidateConfigs(args(f), ts5), /original absolute baseUrl required/);
  } finally { f.dispose(); }
});

test('rejects implicit ambient discovery rather than changing its lookup roots', () => {
  const f = fixture();
  try {
    const base = join(f.worker, 'base.json');
    const config = JSON.parse(readFileSync(base, 'utf8'));
    delete config.compilerOptions.types;
    writeFileSync(base, JSON.stringify(config));
    assert.throws(() => prepareCandidateConfigs(args(f), ts5), /explicit ambient types required/);
  } finally { f.dispose(); }
});

test('refuses local full-graph execution before inspecting compiler or project configs', async () => {
  const f = fixture();
  try {
    const env = { ...process.env };
    delete env.GITHUB_ACTIONS;
    const capture = await captureResolutionProcess({ command: process.execPath,
      args: [fileURLToPath(new URL('./native-typecheck-candidate.mjs', import.meta.url)), '--compiler-root', '/nonexistent', '--output', f.output],
      cwd: f.root, env, stdoutPath: join(f.root, 'stdout.log'), stderrPath: join(f.root, 'stderr.log') });
    assert.equal(capture.status, 1);
    assert.match(readFileSync(capture.stderr.path, 'utf8'), /CI Linux x64 runner required/);
    assert.equal(capture.stdout.bytes, 0);
  } finally { f.dispose(); }
});


function apiAdmissionFixture() {
  const root = '/synthetic-observation';
  const hash = value => createHash('sha256').update(value).digest('hex');
  const file = (path, source) => ({ path, sourcePath: path, realpath: path,
    bytes: Buffer.byteLength(source), sha256: hash(source), textSha256: hash(source) });
  const config = file(`${root}/tsconfig.json`, '{}');
  const roots = [`${root}/a.ts`], ambientFile = `${root}/node_modules/@types/fixture/index.d.ts`;
  const compiler = { version: '5.9.3', main: `${root}/typescript.js`, mainBytes: 1,
    mainSha256: hash('a'), packagePath: `${root}/package.json`, packageBytes: 1, packageSha256: hash('b') };
  const report = { schema: 'original-resolution-capture/v2', compiler, configPath: config.path, configSources: [config],
    roots, rootsSha256: hash(JSON.stringify(roots)), explicitTypes: ['fixture'], options: { strict: true },
    files: [file(roots[0], 'export {};'), file(ambientFile, 'declare const x: string;')],
    edges: [{ kind: 'module', from: roots[0], request: 'unresolved-example', rawModeDefined: true, rawMode: 99, resolved: null }],
    ambient: [{ request: 'fixture', rawModeDefined: false, rawMode: null,
      resolved: { resolvedFileName: ambientFile, primary: true } }], undefinedModeCount: 1,
    sourceRedirects: { schema: 'original-source-redirects/v1', redirects: [], targets: [] } };
  const expected = { output: `${root}/unit.original-api.json`, configPath: config.path,
    configBytes: config.bytes, configSha256: config.sha256, compiler, options: { strict: true }, rootFiles: roots,
    ambientTypes: [{ requested: 'fixture', original: ambientFile }] };
  const encode = current => {
    const bytes = Buffer.from(JSON.stringify(current));
    const summary = { schema: 'original-resolution-capture-summary/v2', output: expected.output,
      bytes: bytes.length, sha256: hash(bytes), configPath: config.path, rootsSha256: current.rootsSha256,
      rootCount: current.roots.length, sourceCount: current.files.length, edgeCount: current.edges.length,
      ambientCount: current.ambient.length, undefinedModeCount: current.undefinedModeCount,
      sourceRedirectCount: current.sourceRedirects.redirects.length };
    return { bytes, summary };
  };
  return { report, expected, encode };
}
test('admits a complete independent API report while retaining unresolved and undefined mode observations', () => {
  const f = apiAdmissionFixture(), input = f.encode(f.report);
  const result = verifyOriginalApiReport(input.bytes, input.summary, f.expected);
  assert.equal(result.complete, true); assert.equal(result.equivalenceAccepted, false);
  assert.equal(result.undefinedModeCount, 1); assert.equal(result.edgeCount, 1);
});
test('admits a nonempty original redirect observation without accepting native equivalence', () => {
  const f = apiAdmissionFixture(), target = '/synthetic-observation/a/index.d.ts', path = '/synthetic-observation/b/index.d.ts';
  const text = 'export interface Value {}', digest = createHash('sha256').update(text).digest('hex');
  f.report.files.push(...[target, path].map(path => ({ path, sourcePath: path, realpath: path,
    bytes: Buffer.byteLength(text), sha256: digest, textSha256: digest })));
  f.report.sourceRedirects = { schema: 'original-source-redirects/v1', redirects: [{
    path, sourcePath: path, target, targetSourcePath: target, unredirectedPath: path,
    targetTextSha256: digest, unredirectedTextSha256: digest, targetObjectInProgram: true, unredirectedObjectInProgram: false,
  }], targets: [{ targetSourcePath: target, aliases: [path] }] };
  const input = f.encode(f.report), accepted = verifyOriginalApiReport(input.bytes, input.summary, f.expected);
  assert.equal(accepted.sourceRedirectCount, 1); assert.equal(accepted.equivalenceAccepted, false);
  input.summary.sourceRedirectCount = 0;
  assert.throws(() => verifyOriginalApiReport(input.bytes, input.summary, f.expected), /summary differs/);
});
for (const mutation of ['roots', 'ambient', 'config', 'compiler', 'bytes', 'mode', 'options', 'redirects', 'old-schema']) {
  test(`rejects independent API evidence with changed ${mutation}`, () => {
    const f = apiAdmissionFixture();
    if (mutation === 'roots') f.report.roots = ['/foreign/root.ts'];
    if (mutation === 'ambient') f.report.ambient[0].resolved.resolvedFileName = '/foreign/ambient.d.ts';
    if (mutation === 'config') f.report.configSources[0].sha256 = '0'.repeat(64);
    if (mutation === 'compiler') f.report.compiler = { ...f.report.compiler, mainSha256: '0'.repeat(64) };
    if (mutation === 'mode') f.report.edges[0].rawMode = 200;
    if (mutation === 'options') f.report.options.strict = false;
    if (mutation === 'redirects') f.report.sourceRedirects.targets = [{ targetSourcePath: '/foreign/target', aliases: [] }];
    if (mutation === 'old-schema') f.report.schema = 'original-resolution-capture/v1';
    const input = f.encode(f.report);
    if (mutation === 'bytes') input.summary.sha256 = '0'.repeat(64);
    assert.throws(() => verifyOriginalApiReport(input.bytes, input.summary, f.expected), /original API observation/);
  });
}


test('original API CLI refuses local and foreign-workspace graphs before inspecting project configs', async () => {
  const f = fixture();
  try {
    for (const foreign of [false, true]) {
      const env = { ...process.env };
      delete env.GITHUB_ACTIONS;
      if (foreign) { env.GITHUB_ACTIONS = 'true'; env.GITHUB_WORKSPACE = f.root; env.RUNNER_TEMP = f.root; }
      const suffix = foreign ? 'foreign' : 'local';
      const capture = await captureResolutionProcess({ command: process.execPath,
        args: [fileURLToPath(new URL('./native-original-resolution-capture.mjs', import.meta.url)),
          '--config', '/nonexistent/original.json', '--output', join(f.root, `${suffix}.json`)],
        cwd: f.root, env, stdoutPath: join(f.root, `${suffix}.stdout.log`), stderrPath: join(f.root, `${suffix}.stderr.log`) });
      assert.equal(capture.status, 1); assert.equal(capture.stdout.bytes, 0);
      assert.match(readFileSync(capture.stderr.path, 'utf8'), foreign
        ? /workspace differs/ : /CI Linux x64 runner required/);
    }
  } finally { f.dispose(); }
});


test('admits an API report from a real tiny original program with independently parsed options and roots', () => {
  const f = fixture();
  try {
    const cap = { maxRoots: 4, maxFiles: 200, maxEdges: 500, maxFileBytes: 4194304,
      maxSourceBytes: 33554432, maxOutputBytes: 4194304 };
    const compiler = { fixture: 'real pinned TS5 API, synthetic input only' };
    const report = captureOriginalResolution({ ts: ts5, configPath: f.unit, limits: cap, compilerIdentity: compiler });
    const parsed = ts5.getParsedCommandLineOfConfigFile(f.unit, {}, { ...ts5.sys, onUnRecoverableConfigFileDiagnostic: assert.fail });
    const bytes = Buffer.from(JSON.stringify(report) + '\n'), configBytes = readFileSync(f.unit);
    const hash = value => createHash('sha256').update(value).digest('hex');
    const output = join(f.root, 'fixture.original-api.json');
    const summary = { schema: 'original-resolution-capture-summary/v2', output, bytes: bytes.length, sha256: hash(bytes),
      configPath: f.unit, rootsSha256: report.rootsSha256, rootCount: report.roots.length, sourceCount: report.files.length,
      edgeCount: report.edges.length, ambientCount: report.ambient.length, undefinedModeCount: report.undefinedModeCount,
      sourceRedirectCount: report.sourceRedirects.redirects.length };
    const expected = { output, configPath: f.unit, configBytes: configBytes.length, configSha256: hash(configBytes),
      compiler, rootFiles: [...parsed.fileNames].sort(), options: snapshotOriginalOptions(parsed.options, f.unit),
      ambientTypes: [{ requested: 'fixture-ambient', original: resolve(f.worker, 'node_modules/@types/fixture-ambient/index.d.ts') }] };
    const accepted = verifyOriginalApiReport(bytes, summary, expected);
    assert.equal(accepted.complete, true); assert.equal(accepted.equivalenceAccepted, false); assert.equal(accepted.rootCount, 2);
  } finally { f.dispose(); }
});
