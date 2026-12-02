import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { observeOriginalPartition, observeOriginalFinalization, parseOriginalPilotArguments } from './original-typecheck-pilot.mjs';
import { captureOriginalResolution } from './native-original-resolution-capture.mjs';
import { verifyOriginalPilotReport, captureOriginalPilot } from './native-typecheck-candidate.mjs';

const ts = createRequire(import.meta.url)('typescript');
const limits = { maxRoots: 4, maxFiles: 200, maxEdges: 500, maxFileBytes: 4194304,
  maxSourceBytes: 33554432, maxOutputBytes: 4194304 };
const hash = value => createHash('sha256').update(value).digest('hex');
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'original-pilot-tiny-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'types/local'), { recursive: true });
  writeFileSync(join(root, 'types/local/index.d.ts'), 'declare const ambient: string;\n');
  writeFileSync(join(root, 'main.ts'), "import {value} from './dep'; export const wrong: string = value;\n");
  writeFileSync(join(root, 'dep.ts'), 'export const value = 1;\n');
  const configPath = join(root, 'tsconfig.json');
  writeFileSync(configPath, JSON.stringify({ compilerOptions: { noEmit: true, strict: true, target: 'ES2022',
    module: 'ESNext', moduleResolution: 'Bundler', skipLibCheck: true, types: ['local'], typeRoots: ['./types'] },
    files: ['main.ts', 'dep.ts'] }));
  return { root, configPath, ts, limits, compilerIdentity: { fixture: true } };
}
function encode(report, output) {
  const bytes = Buffer.from(JSON.stringify(report) + '\n');
  return { bytes, summary: { schema: 'original-typecheck-pilot-summary/v1', output, bytes: bytes.length, sha256: hash(bytes),
    sourceCount: report.input.files.length, rootCount: report.input.roots.length, index: report.selection.index, total: report.selection.total,
    earlyDiagnostics: report.early.diagnostics.length, semanticRequired: report.early.semanticRequired,
    selectedCount: report.partition?.selected.length ?? 0, selectedDiagnostics: report.partition?.diagnostics.length ?? 0,
    fullConfigurationCheckComplete: false, equivalenceAccepted: false } };
}

test('pilot uses the complete tiny original Program and never reports a complete configuration check', t => {
  const f = fixture(t), report = observeOriginalPartition({ ...f, index: 0, total: 16 });
  const baseline = captureOriginalResolution(f);
  assert.deepEqual(report.input, baseline);
  assert.equal(report.input.roots.length, 2);
  assert.ok(report.input.files.some(file => file.path === join(f.root, 'main.ts')));
  assert.ok(report.input.files.some(file => file.path === join(f.root, 'dep.ts')));
  assert.ok(report.input.files.some(file => file.path === join(f.root, 'types/local/index.d.ts')));
  assert.equal(report.fullConfigurationCheckComplete, false);
  assert.equal(report.equivalenceAccepted, false);
  const input = encode(report, join(f.root, 'report.json'));
  const admitted = verifyOriginalPilotReport(input.bytes, input.summary, baseline, input.summary.output);
  assert.equal(admitted.observationComplete, true); assert.equal(admitted.fullConfigurationCheckComplete, false);
  assert.equal(admitted.inputMatchesBaseline, true); assert.equal(admitted.equivalenceAccepted, false);
  for (const change of [
    v => { v.fullConfigurationCheckComplete = true; },
    v => { v.input.files[0].sha256 = '0'.repeat(64); },
    v => { v.early.files[0] = { fileName: '/foreign/file.ts' }; },
    v => { v.partition.selected = []; },
  ]) {
    const changed = structuredClone(report); change(changed); const framed = encode(changed, input.summary.output);
    assert.throws(() => verifyOriginalPilotReport(framed.bytes, framed.summary, baseline, framed.summary.output), /original pilot/);
  }
  input.summary.selectedCount++;
  assert.throws(() => verifyOriginalPilotReport(input.bytes, input.summary, baseline, input.summary.output), /summary differs/);
});

test('pilot preserves early CLI short-circuit and rejects invalid selections on tiny input', t => {
  const f = fixture(t);
  writeFileSync(join(f.root, 'main.ts'), 'export const = ;\n');
  const report = observeOriginalPartition({ ...f, index: 0, total: 16 });
  assert.equal(report.early.semanticRequired, false); assert.equal(report.partition, null);
  const input = encode(report, join(f.root, 'report.json'));
  assert.equal(verifyOriginalPilotReport(input.bytes, input.summary, captureOriginalResolution(f), input.summary.output).observationComplete, true);
  for (const selection of [{ index: -1, total: 16 }, { index: 0, total: 0 }, { index: 0, total: 65 }])
    assert.throws(() => observeOriginalPartition({ ...f, ...selection }), /bounded pilot selection/);
});

test('pilot CLI grammar fixes sixteen partitions and accepts only canonical indices or finalization', () => {
  assert.deepEqual(parseOriginalPilotArguments(['--output', '/tmp/new.json']),
    { output: '/tmp/new.json', phase: 'semantic', index: 0, total: 16 });
  for (let index = 0; index < 16; index++)
    assert.deepEqual(parseOriginalPilotArguments(['--output', '/tmp/new.json', '--index', String(index)]),
      { output: '/tmp/new.json', phase: 'semantic', index, total: 16 });
  assert.deepEqual(parseOriginalPilotArguments(['--output', '/tmp/new.json', '--phase', 'finalize']),
    { output: '/tmp/new.json', phase: 'finalize' });
  for (const index of ['00', '01', '+1', '-0', '-1', '1.0', '1e0', ' 1', '1 ', '16', 'Infinity', '', 1, undefined])
    assert.throws(() => parseOriginalPilotArguments(['--output', '/tmp/new.json', '--index', index]), /expected --output/);
  for (const args of [[], ['--output'], ['--output', ''], ['--index', '0', '--output', '/tmp/new.json'],
    ['--output', '/tmp/new.json', '--phase', 'semantic'], ['--output', '/tmp/new.json', '--total', '16'],
    ['--output', '/tmp/new.json', '--phase', 'finalize', '--index', '0'],
    ['--output', '/tmp/new.json', '--index', '0', '--index', '0']])
    assert.throws(() => parseOriginalPilotArguments(args), /expected --output/);
});

function instrumentCompiler(transform, parse = value => value) {
  return { ...ts,
    getParsedCommandLineOfConfigFile(...args) { return parse(ts.getParsedCommandLineOfConfigFile(...args)); },
    createProgram(...args) {
      const program = ts.createProgram(...args);
      transform(program);
      return program;
    } };
}

test('finalization observes real pinned noEmit boundary without semantic or declaration collection on a tiny complete Program', t => {
  const f = fixture(t);
  const config = JSON.parse(readFileSync(f.configPath, 'utf8'));
  config.compilerOptions.noEmitOnError = true;
  writeFileSync(f.configPath, JSON.stringify(config));
  const baseline = captureOriginalResolution(f);
  let calls = 0;
  const compiler = instrumentCompiler(program => {
    program.getSemanticDiagnostics = () => { throw new Error('unexpected full semantic diagnostics'); };
    program.getDeclarationDiagnostics = () => { throw new Error('unexpected declaration diagnostics'); };
    const realEmit = program.emit;
    program.emit = (...args) => { calls++; return realEmit(...args); };
  });
  const report = observeOriginalFinalization({ ...f, ts: compiler });
  assert.equal(calls, 1);
  assert.deepEqual(report.input, baseline);
  assert.equal(report.schema, 'original-typecheck-finalization/v1');
  assert.equal(report.input.roots.length, 2);
  assert.equal(report.early.semanticRequired, true);
  assert.deepEqual(report.emission, { emitSkipped: false, diagnostics: [] });
  assert.equal(report.fullConfigurationCheckComplete, false);
  assert.equal(report.equivalenceAccepted, false);
  assert.equal('selection' in report, false);
  assert.equal('partition' in report, false);
});

test('finalization preserves early short-circuit while still observing the real noEmit boundary', t => {
  const f = fixture(t);
  writeFileSync(join(f.root, 'main.ts'), 'export const = ;\n');
  let calls = 0;
  const compiler = instrumentCompiler(program => {
    program.getSemanticDiagnostics = () => { throw new Error('unexpected semantic diagnostics'); };
    const realEmit = program.emit;
    program.emit = (...args) => { calls++; return realEmit(...args); };
  });
  const report = observeOriginalFinalization({ ...f, ts: compiler });
  assert.equal(calls, 1);
  assert.equal(report.early.semanticRequired, false);
  assert.ok(report.early.diagnostics.length > 0);
  assert.deepEqual(report.emission.diagnostics, []);
  assert.equal(report.fullConfigurationCheckComplete, false);
});

test('finalization rejects build or emit configurations before entering emit', t => {
  for (const change of [{ noEmit: false }, { incremental: true }, { composite: true }, { declaration: true }]) {
    const f = fixture(t);
    const config = JSON.parse(readFileSync(f.configPath, 'utf8'));
    Object.assign(config.compilerOptions, change);
    writeFileSync(f.configPath, JSON.stringify(config));
    const compiler = instrumentCompiler(program => { program.emit = () => { throw new Error('emit must not start'); }; });
    assert.throws(() => observeOriginalFinalization({ ...f, ts: compiler }), /only noEmit programs/);
  }
  const f = fixture(t);
  const compiler = instrumentCompiler(program => { program.emit = () => { throw new Error('emit must not start'); }; }, parsed => {
    parsed.options.tscBuild = true;
    return parsed;
  });
  assert.throws(() => observeOriginalFinalization({ ...f, ts: compiler }), /build-mode finalization is unsupported/);
});

test('finalization refuses any output callback or claimed emitted file', t => {
  for (const write of [true, false]) {
    const f = fixture(t);
    const compiler = instrumentCompiler(program => {
      const realEmit = program.emit;
      program.emit = (...args) => write
        ? args[1](join(f.root, 'forbidden.js'), 'forbidden', false)
        : { ...realEmit(...args), emittedFiles: [join(f.root, 'forbidden.js')] };
    });
    assert.throws(() => observeOriginalFinalization({ ...f, ts: compiler }),
      write ? /unexpected finalization output write/ : /unexpected noEmit finalization result/);
    assert.equal(existsSync(join(f.root, 'forbidden.js')), false);
  }
});

test('pilot CLI rejects local and foreign-workspace graphs before reading original config', t => {
  const f = fixture(t);
  for (const foreign of [false, true]) {
    const env = { ...process.env }; delete env.GITHUB_ACTIONS;
    if (foreign) { env.GITHUB_ACTIONS = 'true'; env.GITHUB_WORKSPACE = f.root; env.RUNNER_TEMP = f.root; }
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('./original-typecheck-pilot.mjs', import.meta.url)),
      '--output', join(f.root, 'report.json')], { env, encoding: 'utf8', timeout: 10000, maxBuffer: 1048576 });
    assert.equal(result.status, 1); assert.equal(result.stdout, '');
    assert.match(result.stderr, foreign ? /workspace differs/ : /CI Linux x64 runner required/);
  }
});

test('pilot is not started when its original API baseline is incomplete', async t => {
  const f = fixture(t);
  const observation = await captureOriginalPilot(f.root, []);
  assert.equal(observation.capture, null);
  assert.equal(observation.assessment.observationComplete, false);
  assert.equal(observation.assessment.fullConfigurationCheckComplete, false);
  assert.match(observation.assessment.error, /baseline incomplete; pilot not started/);
  assert.deepEqual(JSON.parse(readFileSync(join(f.root, 'original-pilot-result.json'), 'utf8')), observation);
  assert.equal(existsSync(join(f.root, 'unit.original-pilot.stdout.log')), false);
  assert.equal(existsSync(join(f.root, 'unit.original-pilot.json')), false);
});
