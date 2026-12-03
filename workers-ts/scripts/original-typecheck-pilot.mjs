import { createHash } from 'node:crypto';
import { lstatSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { captureOriginalResolution, loadPinnedOriginalCompiler, assertIsolatedOriginalOutput } from './native-original-resolution-capture.mjs';
import { captureEarlyDiagnostics, captureDiagnosticPartition, serializeDiagnostic } from './original-typecheck-partition.mjs';

const worker = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const LIMITS = Object.freeze({ maxRoots: 20_000, maxFiles: 20_000, maxEdges: 100_000,
  maxFileBytes: 16 * 1024 * 1024, maxSourceBytes: 128 * 1024 * 1024, maxOutputBytes: 64 * 1024 * 1024 });

function verifyEarlyInventory(early, input) {
  if (!early || early.files.length !== input.files.length) throw new Error('pilot source inventory differs');
  const byPath = new Map(input.files.map(file => [file.path, file.sourcePath]));
  if (early.files.some(file => !byPath.has(file.fileName) || byPath.get(file.fileName) !== file.path))
    throw new Error('pilot source identity differs');
}

/** CLI grammar is deliberately finite. An omitted index retains the first
 * partition, while finalize has no semantic partition selection. */
export function parseOriginalPilotArguments(args) {
  if (!Array.isArray(args) || args.length < 2 || args[0] !== '--output'
      || typeof args[1] !== 'string' || !args[1] || args[1].startsWith('--'))
    throw new Error('expected --output <new report> [--index <0..15> | --phase finalize]');
  if (args.length === 2) return { output: args[1], phase: 'semantic', index: 0, total: 16 };
  if (args.length === 4 && args[2] === '--index' && typeof args[3] === 'string' && /^(?:[0-9]|1[0-5])$/.test(args[3]))
    return { output: args[1], phase: 'semantic', index: Number(args[3]), total: 16 };
  if (args.length === 4 && args[2] === '--phase' && args[3] === 'finalize')
    return { output: args[1], phase: 'finalize' };
  throw new Error('expected --output <new report> [--index <0..15> | --phase finalize]');
}

/** One diagnostic partition from a complete original Program. This cannot
 * produce a complete-configuration pass, even if the selected files are clean. */
export function observeOriginalPartition({ ts, configPath, limits, compilerIdentity, index, total }) {
  if (!Number.isSafeInteger(total) || total < 1 || total > 64 || !Number.isSafeInteger(index) || index < 0 || index >= total)
    throw new Error('invalid bounded pilot selection');
  let early, partition = null;
  const input = captureOriginalResolution({ ts, configPath, limits, compilerIdentity, observeProgram(program) {
    early = captureEarlyDiagnostics(ts, program);
    if (early.semanticRequired) partition = captureDiagnosticPartition(ts, program, { phase: 'semantic', index, total, observeCheckerWork: true });
  } });
  verifyEarlyInventory(early, input);
  return { schema: 'original-typecheck-pilot/v1', input, selection: { index, total }, early, partition,
    fullConfigurationCheckComplete: false, equivalenceAccepted: false,
    limitations: ['Every original root and source remains in the Program; only one semantic partition is observed.',
      'No complete checker result or memory reduction is established. Existing required gates remain unchanged.',
      'Cross-process input identity and complete partition coverage require separate verification before aggregation.'] };
}

/** Observe the pinned noEmit boundary on a fresh complete Program. This does
 * not collect semantic diagnostics and cannot establish a complete check.
 *
 * TS 5.9.3 emitWorker calls handleNoEmitOptions before getTypeChecker. Its
 * noEmit branch invokes emitBuildInfo, whose onlyBuildInfo path cannot emit
 * without incremental/composite/tscBuild. captureEarlyDiagnostics rejects the
 * first two plus declaration/build-info/project-reference modes; reject the
 * internal tscBuild option here as well. No forceDtsEmit argument is supplied.
 */
export function observeOriginalFinalization({ ts, configPath, limits, compilerIdentity }) {
  let early, emission;
  const input = captureOriginalResolution({ ts, configPath, limits, compilerIdentity, observeProgram(program) {
    if (program.getCompilerOptions().tscBuild) throw new Error('build-mode finalization is unsupported');
    early = captureEarlyDiagnostics(ts, program);
    const emitted = program.emit(undefined, () => { throw new Error('unexpected finalization output write'); });
    if (!emitted || typeof emitted.emitSkipped !== 'boolean' || !Array.isArray(emitted.diagnostics)
        || (emitted.emittedFiles !== undefined && (!Array.isArray(emitted.emittedFiles) || emitted.emittedFiles.length))
        || (emitted.sourceMaps !== undefined && (!Array.isArray(emitted.sourceMaps) || emitted.sourceMaps.length)))
      throw new Error('unexpected noEmit finalization result');
    emission = { emitSkipped: emitted.emitSkipped,
      diagnostics: ts.sortAndDeduplicateDiagnostics(emitted.diagnostics).map(serializeDiagnostic) };
  } });
  verifyEarlyInventory(early, input);
  if (!emission) throw new Error('missing noEmit finalization observation');
  return { schema: 'original-typecheck-finalization/v1', input, early, emission,
    fullConfigurationCheckComplete: false, equivalenceAccepted: false,
    limitations: ['The complete original Program was observed at the real pinned noEmit emission boundary.',
      'Semantic diagnostics are not collected by this observation; complete partition coverage requires separate verification.',
      'No complete checker result or cross-compiler equivalence is established. Existing required gates remain unchanged.'] };
}

function main() {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'linux' || process.arch !== 'x64'
      || !process.env.RUNNER_TEMP || !process.env.GITHUB_WORKSPACE) throw new Error('CI Linux x64 runner required');
  const repo = realpathSync(resolve(worker, '..'));
  if (realpathSync(process.env.GITHUB_WORKSPACE) !== repo) throw new Error('CI workspace differs from original repository');
  const args = parseOriginalPilotArguments(process.argv.slice(2));
  const output = resolve(args.output), parent = realpathSync(dirname(output));
  assertIsolatedOriginalOutput(repo, realpathSync(process.env.RUNNER_TEMP), parent);
  const configPath = resolve(worker, 'tsconfig.json');
  const stat = lstatSync(configPath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('invalid original config');
  const { ts, identity } = loadPinnedOriginalCompiler();
  const started = performance.now();
  const context = { ts, compilerIdentity: identity, configPath, limits: LIMITS };
  const observation = args.phase === 'finalize' ? observeOriginalFinalization(context)
    : observeOriginalPartition({ ...context, index: args.index, total: args.total });
  const report = { ...observation, elapsedMs: Math.round(performance.now() - started), nodeResourceUsage: process.resourceUsage() };
  const bytes = Buffer.from(JSON.stringify(report) + '\n');
  if (bytes.length > LIMITS.maxOutputBytes) throw new Error('pilot report exceeds output budget');
  writeFileSync(resolve(parent, output.slice(dirname(output).length + 1)), bytes, { flag: 'wx', mode: 0o600 });
  const phaseSummary = args.phase === 'finalize'
    ? { schema: 'original-typecheck-finalization-summary/v1', emitSkipped: report.emission.emitSkipped,
      emissionDiagnostics: report.emission.diagnostics.length }
    : { schema: 'original-typecheck-pilot-summary/v1', index: report.selection.index, total: report.selection.total,
      ...(report.partition ? { checkerWorkSchema: report.partition.checkerWork.schema } : {}),
      selectedCount: report.partition?.selected.length ?? 0, selectedDiagnostics: report.partition?.diagnostics.length ?? 0 };
  process.stdout.write(JSON.stringify({ ...phaseSummary, output,
    bytes: bytes.length, sha256: sha(bytes), sourceCount: report.input.files.length, rootCount: report.input.roots.length,
    earlyDiagnostics: report.early.diagnostics.length, semanticRequired: report.early.semanticRequired,
    fullConfigurationCheckComplete: false, equivalenceAccepted: false }) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); } catch (error) { process.stderr.write(`${error instanceof Error ? error.message : 'pilot failed'}\n`); process.exitCode = 1; }
}
