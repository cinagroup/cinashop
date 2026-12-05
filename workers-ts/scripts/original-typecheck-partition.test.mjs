import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { captureEarlyDiagnostics, captureDiagnosticPartition, finalizeDiagnostics, serializeDiagnostic } from './original-typecheck-partition.mjs';

const ts = createRequire(import.meta.url)('typescript');
function fixture(t, files, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ts5-partitions-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, source] of Object.entries(files)) {
    const file = join(dir, name); mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, source);
  }
  const roots = Object.keys(files).filter(x => !x.includes('node_modules/') && x.endsWith('.ts')).map(x => join(dir, x));
  const opts = { noEmit: true, strict: true, noUnusedLocals: true, module: ts.ModuleKind.CommonJS, ...options };
  return { dir, program: () => ts.createProgram(roots, opts) };
}
function baseline(program) {
  const diagnostics = [];
  const exitStatus = ts.emitFilesAndReportErrorsAndGetExitStatus(program, d => diagnostics.push(d));
  return { diagnostics: diagnostics.map(serializeDiagnostic), exitStatus };
}
function partitioned(f, total = 3) {
  const early = captureEarlyDiagnostics(ts, f.program());
  const parts = early.semanticRequired ? Array.from({length: total}, (_, index) =>
    captureDiagnosticPartition(ts, f.program(), { phase: 'semantic', index, total })) : [];
  return { early, parts, result: finalizeDiagnostics(ts, f.program(), early, parts) };
}
function compare(t, files, options) {
  const f = fixture(t, files, options), actual = partitioned(f), expected = baseline(f.program());
  assert.deepEqual(actual.result.diagnostics, expected.diagnostics);
  assert.equal(actual.result.exitStatus, expected.exitStatus);
  assert.equal(actual.result.equivalenceAccepted, false);
  return { f, ...actual };
}

test('cross-file references, global declarations, unused and expect-error diagnostics match CLI', t => {
  const { result } = compare(t, {
    'global-a.ts': 'interface Shared { value: number }\n',
    'global-b.ts': 'interface Shared { value: number }\n',
    'a.ts': "export interface Thing { value: number }; export const wrong: Thing = {value: 'x'};\n",
    'b.ts': "import {Thing} from './a'; const unused: Thing = {value: 1};\n// @ts-expect-error\nexport const ok = 1;\n",
  });
  assert.ok(result.diagnostics.some(d => d.code === 2322));
  assert.ok(result.diagnostics.some(d => d.code === 6133));
  assert.ok(result.diagnostics.some(d => d.code === 2578));
});
test('syntax errors stop semantic stage exactly as CLI', t => {
  const { early, parts, result } = compare(t, { 'a.ts': 'export const = ;\n', 'b.ts': "export const x: number = 'bad';\n" });
  assert.equal(early.semanticRequired, false); assert.equal(parts.length, 0);
  assert.ok(!result.diagnostics.some(d => d.code === 2322));
});
test('options diagnostics stop semantic stage exactly as CLI', t => {
  const { early, result } = compare(t, { 'a.ts': "export const x: number = 'bad';\n" },
    { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.Classic });
  assert.equal(early.semanticRequired, false); assert.ok(!result.diagnostics.some(d => d.code === 2322));
});
test('duplicate package redirects remain in complete source inventory', t => {
  const files = {};
  for (const parent of ['a', 'b']) {
    files[`${parent}/main.ts`] = "import type {Value} from 'duplicate-fixture'; export const x: Value = {value:'x'};\n";
    files[`${parent}/node_modules/duplicate-fixture/package.json`] = JSON.stringify({ name: 'duplicate-fixture', version: '1.0.0', types: 'index.d.ts' });
    files[`${parent}/node_modules/duplicate-fixture/index.d.ts`] = 'export interface Value { value: number }\n';
  }
  const { early } = compare(t, files, { moduleResolution: ts.ModuleResolutionKind.Node10 });
  assert.equal(early.files.filter(f => f.fileName.includes('duplicate-fixture/index.d.ts')).length, 2);
});
test('incomplete, duplicate and changed source coverage are refused', t => {
  const f = fixture(t, { 'a.ts': 'export const x = 1;' }), early = captureEarlyDiagnostics(ts, f.program());
  const part = i => captureDiagnosticPartition(ts, f.program(), { phase: 'semantic', index: i, total: 2 });
  assert.throws(() => finalizeDiagnostics(ts, f.program(), early, [part(0)]), /incomplete/);
  assert.throws(() => finalizeDiagnostics(ts, f.program(), early, [part(0), part(0)]), /inconsistent/);
  const changed = part(1); changed.selected = [];
  assert.throws(() => finalizeDiagnostics(ts, f.program(), early, [part(0), changed]), /coverage/);
});
test('unsupported emit, incremental, declaration and project-reference modes are refused', t => {
  for (const options of [{noEmit:false}, {incremental:true}, {composite:true}, {declaration:true}, {declarationMap:true}, {tsBuildInfoFile:'x'}]) {
    const f = fixture(t, {'a.ts': 'export {};'}, options);
    assert.throws(() => captureEarlyDiagnostics(ts, f.program()), /only noEmit/);
  }
  const f = fixture(t, {'a.ts': 'export {};'}), program = f.program();
  program.getProjectReferences = () => [{ path: '/fixture/ref' }];
  assert.throws(() => captureEarlyDiagnostics(ts, program), /only noEmit/);
});
test('global type failures short-circuit semantic work like CLI', t => {
  const { early, result } = compare(t, { 'a.ts': "export const value: number = 'bad';\n" }, { noLib: true });
  assert.equal(early.semanticRequired, false);
  assert.ok(result.diagnostics.some(d => d.code === 2318));
  assert.ok(!result.diagnostics.some(d => d.code === 2322));
});
test('conflicting global declarations preserve related diagnostic information', t => {
  const { result } = compare(t, { 'a.ts': 'interface Shared { value: number }\n', 'b.ts': 'interface Shared { value: string }\n' });
  assert.ok(result.diagnostics.some(d => d.code === 2717 && d.relatedInformation?.length));
});
test('existing config diagnostics do not by themselves block semantic diagnostics', t => {
  const f = fixture(t, { 'a.ts': "export const value: number = 'bad';\n" });
  const make = f.program;
  f.program = () => {
    const p = make();
    p.getConfigFileParsingDiagnostics = () => [{ category: ts.DiagnosticCategory.Error, code: 90001, messageText: 'synthetic config error' }];
    return p;
  };
  const { early, result } = partitioned(f);
  assert.equal(early.semanticRequired, true);
  assert.deepEqual(result.diagnostics, baseline(f.program()).diagnostics);
  assert.ok(result.diagnostics.some(d => d.code === 90001));
  assert.ok(result.diagnostics.some(d => d.code === 2322));
});
test('finalization recomputes the early stage and rejects a forged semantic bypass', t => {
  const f = fixture(t, { 'a.ts': "export const x: number = 'bad';\n" });
  const early = captureEarlyDiagnostics(ts, f.program());
  assert.equal(early.semanticRequired, true);
  const forged = JSON.parse(JSON.stringify(early)); forged.semanticRequired = false; forged.diagnostics = [];
  assert.throws(() => finalizeDiagnostics(ts, f.program(), forged), /early diagnostics/);
  const changed = JSON.parse(JSON.stringify(early)); changed.diagnostics.push({code:99999,category:1,messageText:'fake'});
  assert.throws(() => finalizeDiagnostics(ts, f.program(), changed), /early diagnostics/);
});
test('JSON roundtrip retains canonical and related chains under TS sort and dedup', () => {
  const msg = (text, next) => ({ messageText: text, category: ts.DiagnosticCategory.Error, code: 2339, ...(next ? {next} : {}) });
  const file = { fileName: '/synthetic/a.ts', path: '/synthetic/a.ts' };
  const head = { code: 2304, messageText: msg('canonical', [msg('canonical nested', [msg('inner')])]) };
  const base = { file, start: 2, length: 3, category: ts.DiagnosticCategory.Error, code: 2339,
    messageText: msg('display', [msg('display nested')]), canonicalHead: head,
    relatedInformation: [{file, start: 9, length: 1, code: 1, category: ts.DiagnosticCategory.Message, messageText: msg('related', [msg('nested related')])}] };
  const others = [{...base, start: 7}, {...base, messageText: msg('different display', [msg('other nested')])},
    {...base, canonicalHead: { code: 2305, messageText: 'another canonical' }}];
  const raw = [base, ...others];
  const expected = ts.sortAndDeduplicateDiagnostics(raw).map(serializeDiagnostic);
  const serialized = JSON.parse(JSON.stringify(raw.map(serializeDiagnostic)));
  const actual = ts.sortAndDeduplicateDiagnostics(serialized).map(serializeDiagnostic);
  assert.deepEqual(actual, expected);
  assert.deepEqual(serializeDiagnostic(base).canonicalHead, head);
  assert.deepEqual(serializeDiagnostic(base).relatedInformation[0].messageText, base.relatedInformation[0].messageText);
});
