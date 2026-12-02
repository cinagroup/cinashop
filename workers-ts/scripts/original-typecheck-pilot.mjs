import { createHash } from 'node:crypto';
import { lstatSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { captureOriginalResolution, loadPinnedOriginalCompiler, assertIsolatedOriginalOutput } from './native-original-resolution-capture.mjs';
import { captureEarlyDiagnostics, captureDiagnosticPartition } from './original-typecheck-partition.mjs';

const worker = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const LIMITS = Object.freeze({ maxRoots: 20_000, maxFiles: 20_000, maxEdges: 100_000,
  maxFileBytes: 16 * 1024 * 1024, maxSourceBytes: 128 * 1024 * 1024, maxOutputBytes: 64 * 1024 * 1024 });

/** One diagnostic partition from a complete original Program. This cannot
 * produce a complete-configuration pass, even if the selected files are clean. */
export function observeOriginalPartition({ ts, configPath, limits, compilerIdentity, index, total }) {
  if (!Number.isSafeInteger(total) || total < 1 || total > 64 || !Number.isSafeInteger(index) || index < 0 || index >= total)
    throw new Error('invalid bounded pilot selection');
  let early, partition = null;
  const input = captureOriginalResolution({ ts, configPath, limits, compilerIdentity, observeProgram(program) {
    early = captureEarlyDiagnostics(ts, program);
    if (early.semanticRequired) partition = captureDiagnosticPartition(ts, program, { phase: 'semantic', index, total });
  } });
  if (!early || early.files.length !== input.files.length) throw new Error('pilot source inventory differs');
  const byPath = new Map(input.files.map(file => [file.path, file.sourcePath]));
  if (early.files.some(file => byPath.get(file.fileName) !== file.path)) throw new Error('pilot source identity differs');
  return { schema: 'original-typecheck-pilot/v1', input, selection: { index, total }, early, partition,
    fullConfigurationCheckComplete: false, equivalenceAccepted: false,
    limitations: ['Every original root and source remains in the Program; only one semantic partition is observed.',
      'No complete checker result or memory reduction is established. Existing required gates remain unchanged.',
      'Cross-process input identity and complete partition coverage require separate verification before aggregation.'] };
}

function main() {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'linux' || process.arch !== 'x64'
      || !process.env.RUNNER_TEMP || !process.env.GITHUB_WORKSPACE) throw new Error('CI Linux x64 runner required');
  const repo = realpathSync(resolve(worker, '..'));
  if (realpathSync(process.env.GITHUB_WORKSPACE) !== repo) throw new Error('CI workspace differs from original repository');
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--output') throw new Error('expected --output <new report>');
  const output = resolve(args[1]), parent = realpathSync(dirname(output));
  assertIsolatedOriginalOutput(repo, realpathSync(process.env.RUNNER_TEMP), parent);
  const configPath = resolve(worker, 'tsconfig.json');
  const stat = lstatSync(configPath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('invalid original config');
  const { ts, identity } = loadPinnedOriginalCompiler();
  const started = performance.now();
  const observation = observeOriginalPartition({ ts, compilerIdentity: identity, configPath, limits: LIMITS, index: 0, total: 16 });
  const report = { ...observation, elapsedMs: Math.round(performance.now() - started), nodeResourceUsage: process.resourceUsage() };
  const bytes = Buffer.from(JSON.stringify(report) + '\n');
  if (bytes.length > LIMITS.maxOutputBytes) throw new Error('pilot report exceeds output budget');
  writeFileSync(resolve(parent, output.slice(dirname(output).length + 1)), bytes, { flag: 'wx', mode: 0o600 });
  process.stdout.write(JSON.stringify({ schema: 'original-typecheck-pilot-summary/v1', output,
    bytes: bytes.length, sha256: sha(bytes), sourceCount: report.input.files.length, rootCount: report.input.roots.length,
    index: report.selection.index, total: report.selection.total, earlyDiagnostics: report.early.diagnostics.length,
    semanticRequired: report.early.semanticRequired, selectedCount: report.partition?.selected.length ?? 0,
    selectedDiagnostics: report.partition?.diagnostics.length ?? 0,
    fullConfigurationCheckComplete: false, equivalenceAccepted: false }) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); } catch (error) { process.stderr.write(`${error instanceof Error ? error.message : 'pilot failed'}\n`); process.exitCode = 1; }
}
