import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aggregateOriginalDiagnostics, verifyOriginalFinalizationReport } from './original-typecheck-aggregate.mjs';
import { captureOriginalPilot, verifyOriginalPilotReport } from './native-typecheck-candidate.mjs';

const ts = createRequire(import.meta.url)('typescript');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function records() {
  const files = Array.from({ length: 19 }, (_, i) => ({ fileName: `/original/file${i}.ts`, path: `/original/file${i}.ts` }));
  const input = { roots: files.slice(0, 2).map(f => f.fileName), files: files.map(f => ({ path: f.fileName, sourcePath: f.path })) };
  const early = { schema: 'ts5-diagnostic-early/v1', files, diagnostics: [], semanticRequired: true, declarationEnabled: false };
  const parts = Array.from({ length: 16 }, (_, index) => ({ schema: 'ts5-diagnostic-partition/v1', phase: 'semantic', index, total: 16,
    complete: true, files, selected: files.map((_, i) => i).filter(i => i % 16 === index), diagnostics: [] }));
  const final = { schema: 'original-typecheck-finalization/v1', input, early, emission: { emitSkipped: false, diagnostics: [] },
    fullConfigurationCheckComplete: false, equivalenceAccepted: false };
  return { input, early, parts, final };
}
function frame(report, output) {
  const bytes = Buffer.from(JSON.stringify(report) + '\n');
  const common = { output, bytes: bytes.length, sha256: hash(bytes), sourceCount: report.input.files.length,
    rootCount: report.input.roots.length, earlyDiagnostics: report.early.diagnostics.length, semanticRequired: report.early.semanticRequired,
    fullConfigurationCheckComplete: false, equivalenceAccepted: false };
  const summary = report.emission ? { ...common, schema: 'original-typecheck-finalization-summary/v1',
    emitSkipped: report.emission.emitSkipped, emissionDiagnostics: report.emission.diagnostics.length }
    : { ...common, schema: 'original-typecheck-pilot-summary/v1', ...report.selection,
      selectedCount: report.partition?.selected.length ?? 0, selectedDiagnostics: report.partition?.diagnostics.length ?? 0 };
  return { bytes, summary };
}
function pilot(f, index) {
  return { schema: 'original-typecheck-pilot/v1', input: f.input, early: f.early, selection: { index, total: 16 },
    partition: f.early.semanticRequired ? f.parts[index] : null, fullConfigurationCheckComplete: false, equivalenceAccepted: false };
}

test('coverage requires all sixteen exact Program-order partitions and independent noEmit early stage', () => {
  const f = records(), result = aggregateOriginalDiagnostics(ts, f.early, f.parts, f.final);
  assert.equal(result.diagnosticCoverageComplete, true); assert.equal(result.semanticFilesObserved, 19);
  assert.equal(result.semanticPartitionsObserved, 16); assert.equal(result.observedExitStatus, 0);
  assert.equal(result.fullConfigurationCheckComplete, false); assert.equal(result.equivalenceAccepted, false);
  for (const mutate of [
    p => p.pop(), p => { p[15] = p[0]; }, p => { p[0].selected = [0]; },
    p => { p[1].files.reverse(); }, p => { p[1].complete = false; },
  ]) { const parts = structuredClone(f.parts); mutate(parts); assert.throws(() => aggregateOriginalDiagnostics(ts, f.early, parts, f.final)); }
  const final = structuredClone(f.final); final.early.files.reverse();
  assert.throws(() => aggregateOriginalDiagnostics(ts, f.early, f.parts, final), /early stage differs/);
});

test('aggregate uses pinned TS5 full-chain canonical and related diagnostic ordering after JSON roundtrip', () => {
  const f = records(), file = f.early.files[0];
  const a = { file, start: 0, length: 1, code: 2322, category: 1,
    messageText: { messageText: 'head', code: 2322, category: 1, next: [{ messageText: 'detail', code: 100, category: 1 }] },
    canonicalHead: { code: 1000, messageText: 'canonical' },
    relatedInformation: [{ file: f.early.files[1], start: 2, length: 1, code: 1001, category: 3, messageText: 'related' }] };
  const b = structuredClone(a); b.relatedInformation[0].messageText = 'other';
  const c = structuredClone(a); c.messageText.next[0].messageText = 'other detail';
  const d = structuredClone(a); d.canonicalHead.code = 1100;
  const e = structuredClone(a); e.start = 1;
  const rows = JSON.parse(JSON.stringify([a, b, a, c, d, e])); f.parts[0].diagnostics = rows;
  const result = aggregateOriginalDiagnostics(ts, f.early, f.parts, f.final);
  assert.deepEqual(result.diagnostics, ts.sortAndDeduplicateDiagnostics(rows));
  assert.equal(result.diagnosticCount, 3); assert.equal(result.observedExitStatus, 2);
  // Native TS equality intentionally collapses display/related differences
  // sharing one canonical head and span; distinct heads or spans survive.
  assert.equal(result.diagnostics.filter(row => row.start === 0 && row.canonicalHead.code === 1000).length, 1);
});

test('syntax early short-circuit observes no semantic partitions and retains a failing result', () => {
  const f = records(); f.early.semanticRequired = false;
  f.early.diagnostics.push({ code: 1005, category: 1, messageText: 'expected token' });
  const result = aggregateOriginalDiagnostics(ts, f.early, [], f.final);
  assert.equal(result.semanticPartitionsObserved, 0); assert.equal(result.diagnosticCount, 1);
  assert.throws(() => aggregateOriginalDiagnostics(ts, f.early, f.parts, f.final), /incomplete/);
});

test('finalization admission binds complete original input, emission fields and exact summary', () => {
  const f = records(), output = '/reports/final.json', valid = frame(f.final, output);
  assert.deepEqual(verifyOriginalFinalizationReport(valid.bytes, valid.summary, f.input, output), f.final);
  for (const mutate of [
    r => { r.input.files[0].sourcePath = '/foreign'; }, r => { r.early.files.reverse(); r.early.files.pop(); },
    r => { r.emission.emitSkipped = 1; }, r => { r.emission.emittedFiles = ['bad']; },
    r => { r.emission.diagnostics = [{ code: 'bad', messageText: 'bad', category: 1 }]; },
    r => { r.emission.diagnostics = [{ code: 1, category: 1, messageText: { code: 1, category: 1, messageText: 'head', next: ['bad'] } }]; },
    r => { r.emission.diagnostics = [{ code: 1, category: 1, messageText: { code: 1, category: 9, messageText: 'head' } }]; },
    r => { r.fullConfigurationCheckComplete = true; },
  ]) { const changed = structuredClone(f.final); mutate(changed); const v = frame(changed, output);
    assert.throws(() => verifyOriginalFinalizationReport(v.bytes, v.summary, f.input, output)); }
  valid.summary.emissionDiagnostics++;
  assert.throws(() => verifyOriginalFinalizationReport(valid.bytes, valid.summary, f.input, output), /summary differs/);
  const partition = frame(pilot(f, 15), '/reports/15.json');
  assert.equal(verifyOriginalPilotReport(partition.bytes, partition.summary, f.input, '/reports/15.json', 15).index, 15);
  assert.throws(() => verifyOriginalPilotReport(partition.bytes, partition.summary, f.input, '/reports/15.json', 0));
});

function outputFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'diagnostic-set-tiny-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const f = records(), bytes = Buffer.from(JSON.stringify(f.input)), path = join(root, 'baseline.json'); writeFileSync(path, bytes);
  const originalApi = [{ name: 'unit', assessment: { complete: true, report: { path, bytes: bytes.length, sha256: hash(bytes) } } }];
  return { root, f, originalApi };
}
function simulatedCapture(f, calls, failAt = -1) {
  let active = 0;
  return async options => {
    assert.equal(active++, 0); calls.push(options);
    await new Promise(resolve => setTimeout(resolve, 1));
    const phase = options.args.at(-1), index = Number(phase), output = options.args[options.args.indexOf('--output') + 1];
    const report = phase === 'finalize' ? f.final : pilot(f, index), framed = frame(report, output);
    writeFileSync(output, framed.bytes);
    const stdout = Buffer.from(JSON.stringify(framed.summary) + '\n'); writeFileSync(options.stdoutPath, stdout); writeFileSync(options.stderrPath, '');
    active--; return { complete: calls.length - 1 !== failAt, status: calls.length - 1 === failAt ? 1 : 0,
      stdout: { path: options.stdoutPath, bytes: stdout.length, sha256: hash(stdout) },
      stderr: { path: options.stderrPath, bytes: 0, sha256: hash(Buffer.from('')) } };
  };
}
test('parent sequence admits sixteen serial children and a final boundary without claiming the CLI gate', async t => {
  const { root, f, originalApi } = outputFixture(t), calls = [];
  const result = await captureOriginalPilot(root, originalApi, { ts, captureProcess: simulatedCapture(f, calls) });
  assert.equal(calls.length, 17); assert.equal(result.observations.length, 17);
  assert.equal(result.assessment.diagnosticCoverageComplete, true); assert.equal(result.assessment.fullConfigurationCheckComplete, false);
  assert.equal(result.assessment.equivalenceAccepted, false); assert.equal(calls.at(-1).args.at(-1), 'finalize');
  for (const c of calls) { assert.ok(c.timeoutMs <= 120000); assert.equal(c.maxOutputBytes, 1048576); assert.equal(c.args[0], '--max-old-space-size=8192'); }
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'original-pilot-result.json'), 'utf8')), result);
});
test('parent stops immediately on incomplete child and preserves incomplete coverage evidence', async t => {
  const { root, f, originalApi } = outputFixture(t), calls = [];
  const result = await captureOriginalPilot(root, originalApi, { ts, captureProcess: simulatedCapture(f, calls, 2) });
  assert.equal(calls.length, 3); assert.equal(result.assessment.diagnosticCoverageComplete, false);
  assert.match(result.assessment.error, /incomplete/); assert.equal(result.assessment.fullConfigurationCheckComplete, false);
});
test('shared deadline prevents a child launch without retrying or marking coverage complete', async t => {
  const { root, originalApi } = outputFixture(t); let calls = 0;
  const result = await captureOriginalPilot(root, originalApi, { ts, deadline: performance.now() - 1,
    captureProcess: async () => { calls++; throw new Error('must not launch'); } });
  assert.equal(calls, 0); assert.equal(result.assessment.diagnosticCoverageComplete, false);
  assert.match(result.assessment.error, /deadline exhausted/);
});
