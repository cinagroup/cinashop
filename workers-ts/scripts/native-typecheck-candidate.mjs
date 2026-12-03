import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { verifyCheckerWork } from './original-checker-work.mjs';
import { captureResolutionProcess, readResolutionLines } from './native-resolution-process.mjs';
import { parseResolutionTraceLines, compareResolutionTraces } from './native-resolution-compare.mjs';
import { snapshotOriginalOptions, verifyOriginalSourceRedirects, originalCacheWitnessReader } from './native-original-resolution-capture.mjs';
import { aggregateOriginalDiagnostics, verifyOriginalEarlyInventory, verifyOriginalFinalizationReport } from './original-typecheck-aggregate.mjs';

const ownDir = dirname(fileURLToPath(import.meta.url));
const workerDir = resolve(ownDir, '..');
const defaultRepoRoot = resolve(workerDir, '..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = message => { throw new Error(`native candidate: ${message}`); };
const inside = (parent, child) => { const r = relative(parent, child); return r !== '' && r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r); };

function parseConfig(ts, file) {
  const errors = [];
  const host = { ...ts.sys, onUnRecoverableConfigFileDiagnostic: d => errors.push(d) };
  const parsed = ts.getParsedCommandLineOfConfigFile(file, {}, host);
  if (!parsed || errors.length || parsed.errors.length) fail(`configuration parse failed: ${file}`);
  return parsed;
}
function optionsWithoutProjection(options) {
  const result = { ...options };
  for (const key of ['baseUrl', 'paths', 'pathsBasePath', 'rootDir', 'configFilePath', 'types']) delete result[key];
  return result;
}
function ambientFiles(ts, file, options) {
  if (!Array.isArray(options.types) || options.types.some(v => typeof v !== 'string'))
    fail('explicit ambient types required');
  return options.types.map(name => {
    const resolved = ts.resolveTypeReferenceDirective(name, file, options, ts.sys).resolvedTypeReferenceDirective;
    if (!resolved?.resolvedFileName) fail(`ambient type unresolved: ${name}`);
    return realpathSync(resolved.resolvedFileName);
  });
}
function projectedPaths(options) {
  if (typeof options.baseUrl !== 'string' || !isAbsolute(options.baseUrl)) fail('original absolute baseUrl required');
  const paths = {};
  for (const [key, targets] of Object.entries(options.paths ?? {})) {
    if (!Array.isArray(targets) || targets.some(v => typeof v !== 'string')) fail('invalid original paths');
    paths[key] = targets.map(target => resolve(options.baseUrl, target));
  }
  // A matched paths pattern suppresses baseUrl even if none of its targets
  // exists. Only supply the catch-all when the original has no such pattern.
  if (!Object.hasOwn(paths, '*')) paths['*'] = [resolve(options.baseUrl, '*')];
  return paths;
}

/** Parse, project and verify configuration only. This creates no TS Program. */
export function prepareCandidateConfigs({ unitConfig, runtimeConfig, outputDir, repoRoot }, ts) {
  if (!ts?.sys || typeof ts.getParsedCommandLineOfConfigFile !== 'function'
      || typeof ts.resolveTypeReferenceDirective !== 'function') fail('TypeScript 5 config API required');
  for (const value of [unitConfig, runtimeConfig, outputDir, repoRoot]) if (typeof value !== 'string' || !isAbsolute(value)) fail('absolute paths required');
  const originals = [unitConfig, runtimeConfig].map(path => ({ path, parsed: parseConfig(ts, path) }));
  mkdirSync(outputDir, { recursive: false });
  const results = [];
  for (const [index, original] of originals.entries()) {
    const paths = projectedPaths(original.parsed.options);
    const types = ambientFiles(ts, original.path, original.parsed.options);
    const target = resolve(outputDir, index === 0 ? 'unit.candidate.json' : 'runtime.candidate.json');
    const config = { extends: original.path, compilerOptions: { baseUrl: null, paths, rootDir: repoRoot, types } };
    writeFileSync(target, `${JSON.stringify(config, null, 2)}\n`, { flag: 'wx' });
    const parsed = parseConfig(ts, target);
    const roots = values => [...values].map(v => resolve(v)).sort();
    if (!isDeepStrictEqual(roots(parsed.fileNames), roots(original.parsed.fileNames))) fail('candidate root set differs');
    if (!isDeepStrictEqual(optionsWithoutProjection(parsed.options), optionsWithoutProjection(original.parsed.options))) fail('candidate compiler options differ');
    if (parsed.options.baseUrl !== undefined || resolve(parsed.options.rootDir ?? '') !== resolve(repoRoot)
        || !isDeepStrictEqual(parsed.options.paths, paths) || !isDeepStrictEqual(parsed.options.types, types)) fail('candidate path projection differs');
    const candidateTypes = ambientFiles(ts, target, parsed.options);
    if (!isDeepStrictEqual(candidateTypes, types)) fail('candidate ambient type identity differs');
    results.push(Object.freeze({ config: target, originalConfig: original.path,
      rootFiles: roots(original.parsed.fileNames), roots: parsed.fileNames.length,
      rootsSha256: sha(Buffer.from(JSON.stringify(roots(parsed.fileNames)))),
      originalRootsSha256: sha(Buffer.from(JSON.stringify(roots(original.parsed.fileNames)))),
      ambientTypes: types.map((resolved, i) => ({ requested: original.parsed.options.types[i], original: resolved, candidate: candidateTypes[i] })),
      optionsProjection: ['baseUrl', 'paths', 'pathsBasePath', 'rootDir', 'types', 'configFilePath'] }));
  }
  return Object.freeze(results);
}

function checkedFile(root, suffix, expected) {
  const file = resolve(root, suffix);
  if (!inside(root, file) || lstatSync(file).isSymbolicLink() || !lstatSync(file).isFile() || !inside(root, realpathSync(file))) fail('compiler file path not isolated');
  const bytes = readFileSync(file);
  if (expected && (bytes.length !== expected.bytes || sha(bytes) !== expected.sha256)) fail('native binary bytes differ');
  return { file, bytes };
}
function validateCompiler(prefix, pin) {
  if (pin.schema !== 'native-typecheck-candidate-pin/v1' || pin.typescriptVersion !== '7.0.2'
      || pin.ci.platform !== 'linux' || pin.ci.arch !== 'x64' || pin.ci.checkers !== 1 || pin.ci.goMemoryLimit !== '6GiB') fail('unexpected compiler pin');
  const lock = JSON.parse(checkedFile(prefix, 'package-lock.json').bytes.toString('utf8'));
  for (const [key, name, location] of [
    ['mainPackage', 'typescript', 'node_modules/typescript'],
    ['platformPackage', '@typescript/typescript-linux-x64', 'node_modules/@typescript/typescript-linux-x64'],
  ]) {
    const expected = pin[key], entry = lock.packages?.[location];
    const installed = JSON.parse(checkedFile(prefix, `${location}/package.json`).bytes.toString('utf8'));
    if (expected?.name !== name || expected.version !== pin.typescriptVersion
        || entry?.version !== expected.version || entry.integrity !== expected.integrity
        || entry.resolved !== expected.tarball || installed.name !== name || installed.version !== expected.version)
      fail('installed compiler package differs from pin');
  }
  if (pin.installedPaths?.mainPackageJson !== 'node_modules/typescript/package.json'
      || pin.installedPaths?.platformPackageJson !== 'node_modules/@typescript/typescript-linux-x64/package.json'
      || pin.installedPaths?.nativeBinary !== 'node_modules/@typescript/typescript-linux-x64/lib/tsc') fail('compiler paths differ');
  return checkedFile(prefix, pin.installedPaths.nativeBinary, pin.nativeBinary).file;
}

function observedFileEvidence(files) {
  let totalBytes = 0;
  return files.map(({ path, category }) => {
    const actual = realpathSync(path), stat = statSync(actual);
    totalBytes += stat.size;
    if (!stat.isFile() || stat.size > 16777216 || totalBytes > 134217728) fail('observed source inventory exceeds bounds');
    const bytes = readFileSync(actual);
    if (bytes.length !== stat.size) fail('observed source changed while hashing');
    return { path, category, realpath: actual, bytes: bytes.length, sha256: sha(bytes) };
  });
}

/** Compare the captured file contents as well as the resolution trace. The two
 * compilers install their standard libraries under different absolute roots. */
export function compareCapturedResolution(original, native) {
  const comparison = compareResolutionTraces(original, native);
  function snapshots(trace) {
    const projects = [], libraries = new Map();
    if (trace.fileEvidence?.length !== trace.files.length) fail('missing resolution file evidence');
    for (const [index, file] of trace.files.entries()) {
      const item = trace.fileEvidence[index];
      if (item?.path !== file.path || item.category !== file.category ||
          !Number.isSafeInteger(item.bytes) || item.bytes < 0 || !/^[a-f0-9]{64}$/.test(item.sha256))
        fail('invalid resolution file evidence');
      const { path, realpath, bytes, sha256 } = item;
      if (file.category === 'project') projects.push({ path, realpath, bytes, sha256 });
      else {
        const library = relative(trace.compilerLibRoot, path);
        libraries.set(library, { path: library, bytes, sha256 });
      }
    }
    return { projects: projects.sort((a, b) => a.path.localeCompare(b.path)), libraries };
  }
  const left = snapshots(original), right = snapshots(native);
  const projectContentEqual = isDeepStrictEqual(left.projects, right.projects);
  const differences = (a, b) => [...a.values()].filter(item => !isDeepStrictEqual(item, b.get(item.path)));
  const libraryContents = { leftOnly: differences(left.libraries, right.libraries),
    rightOnly: differences(right.libraries, left.libraries) };
  const libraryContentEqual = libraryContents.leftOnly.length === 0 && libraryContents.rightOnly.length === 0;
  return { ...comparison, projectContentEqual, libraryContentEqual,
    projectEqual: comparison.projectEqual && projectContentEqual,
    equal: comparison.equal && projectContentEqual && libraryContentEqual,
    mismatches: { ...comparison.mismatches, libraryContents } };
}

/** Admit one separately captured original-API observation. This verifies input
 * identity and framing only; it does not infer equivalence with native traces. */
export function verifyOriginalApiReport(bytes, summary, expected) {
  const reject = message => fail(`original API observation ${message}`);
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 67108864
      || !summary || summary.schema !== 'original-resolution-capture-summary/v2'
      || summary.output !== expected.output || summary.bytes !== bytes.length || summary.sha256 !== sha(bytes)) reject('report bytes differ');
  let report;
  try { report = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)); }
  catch { reject('report is not exact UTF8 JSON'); }
  if (report?.schema !== 'original-resolution-capture/v2' || report.configPath !== expected.configPath
      || !isDeepStrictEqual(report.compiler, expected.compiler)
      || !isDeepStrictEqual(report.options, expected.options)
      || !isDeepStrictEqual(report.roots, expected.rootFiles)
      || report.rootsSha256 !== sha(Buffer.from(JSON.stringify(expected.rootFiles)))
      || !isDeepStrictEqual(report.explicitTypes, expected.ambientTypes.map(item => item.requested))) reject('original input identity differs');
  const image = item => item && typeof item.path === 'string' && isAbsolute(item.path)
    && typeof item.realpath === 'string' && isAbsolute(item.realpath)
    && Number.isSafeInteger(item.bytes) && item.bytes >= 0 && item.bytes <= 16777216
    && typeof item.sha256 === 'string' && /^[a-f0-9]{64}$/.test(item.sha256);
  if (!Array.isArray(report.configSources) || !report.configSources.length || !report.configSources.every(image)
      || !report.configSources.some(item => item.path === expected.configPath
        && item.bytes === expected.configBytes && item.sha256 === expected.configSha256)
      || new Set(report.configSources.map(item => item.path)).size !== report.configSources.length) reject('configuration provenance differs');
  if (!Array.isArray(report.files) || !report.files.length || report.files.length > 20000 || !report.files.every(image)
      || report.files.reduce((sum, item) => sum + item.bytes, 0) > 134217728
      || new Set(report.files.map(item => item.path)).size !== report.files.length
      || expected.rootFiles.some(file => !report.files.some(item => item.path === file))) reject('source inventory differs');
  const mode = row => typeof row.rawModeDefined === 'boolean'
    && (row.rawModeDefined ? row.rawMode === 1 || row.rawMode === 99 : row.rawMode === null);
  const resolution = row => row && mode(row) && typeof row.request === 'string' && row.request.length > 0
    && (row.resolved === null || row.resolved && typeof row.resolved === 'object'
      && typeof row.resolved.resolvedFileName === 'string' && isAbsolute(row.resolved.resolvedFileName));
  if (!Array.isArray(report.edges) || report.edges.length > 100000
      || !report.edges.every(row => resolution(row) && ['module', 'type'].includes(row.kind)
        && typeof row.from === 'string' && isAbsolute(row.from))
      || !Array.isArray(report.ambient) || report.edges.length + report.ambient.length > 100000
      || report.ambient.length !== expected.ambientTypes.length || !report.ambient.every(resolution)
      || expected.ambientTypes.some(item => !report.ambient.some(row => row.request === item.requested
        && row.resolved?.resolvedFileName === item.original
        && report.files.some(file => file.realpath === item.original)))) reject('resolution identity differs');
  let sourceRedirectCount;
  try { sourceRedirectCount = verifyOriginalSourceRedirects(report.sourceRedirects, report.files); }
  catch { reject('source redirect observation differs'); }
  const counts = { rootCount: report.roots.length, sourceCount: report.files.length, sourceRedirectCount,
    edgeCount: report.edges.length, ambientCount: report.ambient.length,
    undefinedModeCount: [...report.edges, ...report.ambient].filter(row => !row.rawModeDefined).length };
  if (report.undefinedModeCount !== counts.undefinedModeCount || summary.configPath !== expected.configPath
      || summary.rootsSha256 !== report.rootsSha256 || Object.entries(counts).some(([key, value]) => summary[key] !== value)) reject('summary differs');
  return { complete: true, report: { path: expected.output, bytes: bytes.length, sha256: sha(bytes) }, ...counts,
    equivalenceAccepted: false };
}

async function captureOriginalApiObservations(configs, output, ts5, require) {
  const script = resolve(ownDir, 'native-original-resolution-capture.mjs');
  const main = realpathSync(require.resolve('typescript')), packagePath = realpathSync(require.resolve('typescript/package.json'));
  const mainBytes = readFileSync(main), packageBytes = readFileSync(packagePath);
  const compiler = { version: ts5.version, main, mainBytes: mainBytes.length, mainSha256: sha(mainBytes),
    packagePath, packageBytes: packageBytes.length, packageSha256: sha(packageBytes) };
  const observations = [];
  for (const [index, item] of configs.entries()) {
    const name = index === 0 ? 'unit' : 'runtime';
    const reportPath = resolve(output, `${name}.original-api.json`), configBefore = readFileSync(item.originalConfig);
    const expectedOptions = snapshotOriginalOptions(parseConfig(ts5, item.originalConfig).options, item.originalConfig);
    const disk = statfsSync(output);
    if (disk.bavail * disk.bsize < (2 - index) * 68157440 + 268435456) fail('insufficient disk budget for original API observations');
    const capture = await captureResolutionProcess({ command: process.execPath,
      args: [script, '--config', item.originalConfig, '--output', reportPath], cwd: workerDir, env: process.env,
      stdoutPath: resolve(output, `${name}.original-api.stdout.log`), stderrPath: resolve(output, `${name}.original-api.stderr.log`),
      timeoutMs: 120000, maxOutputBytes: 1048576 });
    let assessment;
    try {
      if (!capture.complete || capture.stderr.bytes !== 0) fail('original API process incomplete or stderr not empty');
      if (sha(readFileSync(item.originalConfig)) !== sha(configBefore)) fail('original API configuration changed during capture');
      const summaryText = readFileSync(capture.stdout.path);
      if (summaryText.length !== capture.stdout.bytes || sha(summaryText) !== capture.stdout.sha256) fail('original API stdout changed');
      const summary = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(summaryText));
      const stat = lstatSync(reportPath);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 67108864) fail('original API report missing or excessive');
      const bytes = readFileSync(reportPath);
      if (bytes.length !== stat.size) fail('original API report changed');
      assessment = verifyOriginalApiReport(bytes, summary, { output: reportPath, configPath: item.originalConfig,
        configBytes: configBefore.length, configSha256: sha(configBefore), compiler, options: expectedOptions,
        rootFiles: item.rootFiles, ambientTypes: item.ambientTypes });
    } catch (error) { assessment = { complete: false, equivalenceAccepted: false,
      error: error instanceof Error ? error.message : 'original API observation failed' }; }
    observations.push({ name, capture, scriptSha256: sha(readFileSync(script)), assessment });
  }
  writeFileSync(resolve(output, 'original-api-result.json'), `${JSON.stringify({ schema: 'original-api-observation/v2', observations,
    limitations: ['Separate original-config API observations only; not a replacement for required typechecks or existing trace comparisons.',
      'Raw undefined modes and internal resolution metadata require explicit cross-compiler mapping before any equivalence acceptance.'] }, null, 2)}\n`, { flag: 'wx' });
  return observations;
}

/** Admit framing and unchanged inputs for one PARTIAL diagnostic observation.
 * No combination of pilot counts or clean diagnostics can accept a full check. */
export function verifyOriginalPilotReport(bytes, summary, baseline, expectedOutput, expectedIndex = 0) {
  const reject = message => fail(`original pilot ${message}`);
  if (!Number.isInteger(expectedIndex) || expectedIndex < 0 || expectedIndex >= 16) reject('invalid expected index');
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 67108864
      || summary?.schema !== 'original-typecheck-pilot-summary/v1' || summary.output !== expectedOutput
      || summary.bytes !== bytes.length || summary.sha256 !== sha(bytes)) reject('report bytes differ');
  let report;
  try { report = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)); }
  catch { reject('report is not exact UTF8 JSON'); }
  if (report?.schema !== 'original-typecheck-pilot/v1' || report.fullConfigurationCheckComplete !== false
      || report.equivalenceAccepted !== false || summary.fullConfigurationCheckComplete !== false
      || summary.equivalenceAccepted !== false || !isDeepStrictEqual(report.input, baseline)
      || !isDeepStrictEqual(report.selection, { index: expectedIndex, total: 16 })) reject('original inputs or partial status differ');
  const early = report.early, part = report.partition, byPath = new Map(baseline.files.map(file => [file.path, file.sourcePath]));
  if (early?.schema !== 'ts5-diagnostic-early/v1' || early.declarationEnabled !== false
      || typeof early.semanticRequired !== 'boolean' || !Array.isArray(early.diagnostics)
      || early.diagnostics.length > 10000 || !Array.isArray(early.files) || early.files.length !== baseline.files.length
      || new Set(early.files.map(file => file?.fileName)).size !== early.files.length
      || early.files.some(file => !file || !byPath.has(file.fileName) || byPath.get(file.fileName) !== file.path)) reject('early source inventory differs');
  verifyOriginalEarlyInventory(early, baseline);
  let selectedCount = 0, selectedDiagnostics = 0;
  if (early.semanticRequired) {
    if (part?.schema !== 'ts5-diagnostic-partition/v1' || part.phase !== 'semantic' || part.index !== expectedIndex || part.total !== 16
        || part.complete !== true || !isDeepStrictEqual(part.files, early.files)
        || !Array.isArray(part.diagnostics) || part.diagnostics.length > 10000) reject('partition differs');
    const selected = [];
    for (let index = expectedIndex; index < early.files.length; index += 16) selected.push(index);
    if (!isDeepStrictEqual(part.selected, selected)) reject('partition selection differs');
    if (Object.hasOwn(part, 'checkerWork')) verifyCheckerWork(part.checkerWork, selected);
    selectedCount = selected.length; selectedDiagnostics = part.diagnostics.length;
  } else if (part !== null || !early.diagnostics.length) reject('short-circuited partition differs');
  if (Object.hasOwn(summary, 'checkerWorkSchema') !== Boolean(part && Object.hasOwn(part, 'checkerWork'))
      || summary.checkerWorkSchema !== part?.checkerWork?.schema) reject('checker work summary differs');
  const counts = { sourceCount: baseline.files.length, rootCount: baseline.roots.length, index: expectedIndex, total: 16,
    earlyDiagnostics: early.diagnostics.length, semanticRequired: early.semanticRequired, selectedCount, selectedDiagnostics };
  if (Object.entries(counts).some(([key, value]) => summary[key] !== value)) reject('summary differs');
  return { observationComplete: true, ...counts, inputMatchesBaseline: true,
    fullConfigurationCheckComplete: false, equivalenceAccepted: false };
}

export async function captureOriginalPilot(output, originalApi, {
  deadline = performance.now() + 720000, ts = createRequire(import.meta.url)('typescript'),
  captureProcess = captureResolutionProcess,
} = {}) {
  const script = resolve(ownDir, 'original-typecheck-pilot.mjs');
  const observations = [], partitions = [];
  const baselineEntry = originalApi.find(item => item.name === 'unit');
  let early, finalization, assessment;
  const readBounded = path => {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 67108864) fail('original diagnostic file missing or excessive');
    const bytes = readFileSync(path);
    if (bytes.length !== stat.size) fail('original diagnostic file changed');
    return bytes;
  };
  try {
    if (!baselineEntry?.assessment.complete) fail('original API baseline incomplete; pilot not started');
    if (!Number.isFinite(deadline) || deadline - performance.now() < 1000) fail('original diagnostic deadline exhausted');
    // Reserve every remaining bounded report plus a fixed upload/work margin.
    const disk = statfsSync(output);
    if (disk.bavail * disk.bsize < 17 * 67108864 + 268435456) fail('insufficient disk budget for original diagnostic set');
    const baselineBytes = readBounded(baselineEntry.assessment.report.path);
    if (baselineBytes.length !== baselineEntry.assessment.report.bytes || sha(baselineBytes) !== baselineEntry.assessment.report.sha256)
      fail('original API baseline changed');
    const baseline = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(baselineBytes));
    const captureOne = async (phase, index) => {
      const remaining = Math.floor(deadline - performance.now());
      if (remaining < 1000) fail('original diagnostic deadline exhausted');
      const stem = phase === 'finalize' ? 'unit.original-finalization'
        : index === 0 ? 'unit.original-pilot' : `unit.original-pilot-${String(index).padStart(2, '0')}`;
      const reportPath = resolve(output, `${stem}.json`);
      const capture = await captureProcess({ command: process.execPath,
        args: ['--max-old-space-size=8192', script, '--output', reportPath,
          ...(phase === 'finalize' ? ['--phase', 'finalize'] : ['--index', String(index)])],
        cwd: workerDir, env: process.env,
        stdoutPath: resolve(output, `${stem}.stdout.log`), stderrPath: resolve(output, `${stem}.stderr.log`),
        timeoutMs: Math.min(120000, remaining), maxOutputBytes: 1048576 });
      const observation = { phase, ...(phase === 'semantic' ? { index, total: 16 } : {}), capture };
      observations.push(observation);
      if (!capture.complete || capture.status !== 0 || capture.signal != null || capture.error != null
          || capture.stderr.bytes !== 0) fail('original diagnostic process incomplete or stderr not empty');
      const stdout = readBounded(capture.stdout.path);
      if (stdout.length > 1048576 || stdout.length !== capture.stdout.bytes || sha(stdout) !== capture.stdout.sha256)
        fail('original diagnostic stdout changed');
      const summary = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout));
      const bytes = readBounded(reportPath);
      let report;
      if (phase === 'finalize') {
        report = verifyOriginalFinalizationReport(bytes, summary, baseline, reportPath);
        observation.assessment = { observationComplete: true, inputMatchesBaseline: true,
          emissionDiagnostics: report.emission.diagnostics.length, fullConfigurationCheckComplete: false, equivalenceAccepted: false };
      } else {
        observation.assessment = verifyOriginalPilotReport(bytes, summary, baseline, reportPath, index);
        report = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
      }
      observation.report = { path: reportPath, bytes: bytes.length, sha256: sha(bytes) };
      if (early && !isDeepStrictEqual(report.early, early)) fail('original diagnostic early stage or file order differs');
      early ??= report.early;
      // Discard each large input before starting the next child. The physical
      // report and its exact hash remain available for independent inspection.
      return phase === 'finalize' ? { early, emission: report.emission }
        : report.partition ? { ...report.partition, files: early.files } : null;
    };
    for (let index = 0; index < 16; index++) {
      const part = await captureOne('semantic', index);
      if (part) partitions.push(part);
      if (!early.semanticRequired) break;
    }
    finalization = await captureOne('finalize');
    assessment = aggregateOriginalDiagnostics(ts, early, partitions, finalization);
  } catch (error) {
    assessment = { observationComplete: false, diagnosticCoverageComplete: false, fullConfigurationCheckComplete: false, equivalenceAccepted: false,
      error: error instanceof Error ? error.message : 'original diagnostic set failed' };
  }
  const result = { schema: 'original-typecheck-pilot-observation/v2', capture: observations[0]?.capture ?? null,
    scriptSha256: sha(readFileSync(script)), observations, assessment,
    limits: { totalPartitions: 16, childTimeoutMs: 120000, childHeapMiB: 8192,
      deadlineScope: 'CI main supplies one deadline shared with preceding compiler, trace and API work; earlier phases retain existing behavior',
      reportBytes: 67108864, aggregateDiagnosticRows: 10000 } };
  writeFileSync(resolve(output, 'original-pilot-result.json'), `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' });
  return result;
}

async function main() {
  // Leave time within the unchanged20-minute job for setup, fixtures and upload.
  // Earlier compiler/trace/API work consumes this same15-minute script budget.
  const originalDiagnosticDeadline = performance.now() + 900000;
  if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'linux' || process.arch !== 'x64'
      || !process.env.RUNNER_TEMP || !process.env.GITHUB_WORKSPACE) fail('CI Linux x64 runner required');
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== '--compiler-root' || args[2] !== '--output') fail('expected --compiler-root <prefix> --output <directory>');
  const temp = realpathSync(process.env.RUNNER_TEMP), workspace = realpathSync(process.env.GITHUB_WORKSPACE);
  const repoRoot = realpathSync(defaultRepoRoot), compilerRoot = realpathSync(args[1]);
  const output = resolve(args[3]), outputParent = realpathSync(dirname(output));
  if (workspace !== repoRoot || !inside(temp, compilerRoot) || !inside(temp, outputParent) && outputParent !== temp
      || inside(repoRoot, compilerRoot) || inside(repoRoot, outputParent) || inside(compilerRoot, outputParent)) fail('candidate paths outside isolated runner area');
  const pin = JSON.parse(readFileSync(resolve(workerDir, 'vendor/typescript-native-7.0.2.json'), 'utf8'));
  const binary = validateCompiler(compilerRoot, pin);
  const require = createRequire(import.meta.url);
  const ts5 = require('typescript');
  if (ts5.version !== '5.9.3') fail('original locked TypeScript 5.9.3 config API required');
  const configs = prepareCandidateConfigs({ unitConfig: resolve(workerDir, 'tsconfig.json'), runtimeConfig: resolve(workerDir, 'tsconfig.runtime-test.json'), outputDir: output, repoRoot }, ts5);
  const checks = [];
  for (const [index, item] of configs.entries()) {
    const log = resolve(output, index === 0 ? 'unit.log' : 'runtime.log');
    const fd = openSync(log, 'wx');
    let child;
    try { child = spawnSync(binary, ['-p', item.config, '--checkers', '1', '--noEmit', '--pretty', 'false', '--extendedDiagnostics'],
      { cwd: workerDir, env: { ...process.env, GOMEMLIMIT: '6GiB' }, stdio: ['ignore', fd, fd] }); }
    finally { closeSync(fd); }
    const text = readFileSync(log, 'utf8');
    const stats = {};
    for (const key of ['Files', 'Errors']) { const match = new RegExp(`^${key}:\\s*(\\d+)\\s*$`, 'm').exec(text); stats[key.toLowerCase()] = match ? Number(match[1]) : null; }
    checks.push({ ...item, status: child.status, signal: child.signal,
      spawnError: child.error?.message ?? null, diagnosticErrors: (text.match(/error TS\d+:/g) ?? []).length, stats, log });
  }
  writeFileSync(resolve(output, 'result.json'), `${JSON.stringify({ schema: 'native-typecheck-candidate/v1',
    compiler: { originalConfigApiVersion: ts5.version, nativeVersion: pin.typescriptVersion, binarySha256: pin.nativeBinary.sha256 }, checks,
    limitations: ['Independent diagnostic; does not replace original typecheck gates.', 'Configuration projection and equal roots do not prove complete module-resolution equivalence.'] }, null, 2)}\n`, { flag: 'wx' });
  if (checks.some(c => c.status !== 0 || c.signal || c.spawnError)) process.exitCode = 1;
  // listFilesOnly stops before checking. These remote-only observations do not
  // replace either original complete type check or prove diagnostic equivalence.
  const originalCli = require.resolve('typescript/bin/tsc');
  const originalLib = dirname(realpathSync(require.resolve('typescript/lib/lib.d.ts')));
  const nativeLib = realpathSync(dirname(binary));
  const originalApi = await captureOriginalApiObservations(configs, output, ts5, require);
  if (originalApi.some(item => !item.assessment.complete)) process.exitCode = 1;
  const resolutions = [];
  const maxOutputBytes = 100663296; // 96 MiB; four serial probes, no heap increase.
  let probesStarted = 0;
  for (const [index, item] of configs.entries()) {
    const name = index === 0 ? 'unit' : 'runtime';
    const captures = [], parsed = [];
    for (const native of [false, true]) {
      const label = `${name}.${native ? 'native' : 'original'}-resolution`;
      const config = native ? item.config : item.originalConfig;
      const command = native ? binary : process.execPath;
      const args = [...(native ? [] : [originalCli]), '-p', config,
        ...(native ? ['--checkers', '1'] : []), '--listFilesOnly', '--traceResolution', '--noEmit', '--pretty', 'false'];
      const disk = statfsSync(output);
      const requiredFree = (4 - probesStarted) * maxOutputBytes + 268435456;
      if (disk.bavail * disk.bsize < requiredFree) fail('insufficient disk budget for resolution observations');
      probesStarted++;
      const capture = await captureResolutionProcess({ command, args, cwd: workerDir,
        env: native ? { ...process.env, GOMEMLIMIT: '6GiB' } : process.env,
        stdoutPath: resolve(output, `${label}.stdout.log`), stderrPath: resolve(output, `${label}.stderr.log`), maxOutputBytes });
      captures.push({ ...capture, configSha256: sha(readFileSync(config)),
        executableSha256: sha(readFileSync(command)), cliSha256: native ? null : sha(readFileSync(originalCli)) });
      try {
        if (!capture.complete || capture.stderr.bytes !== 0) {
          parsed.push({ complete: false, error: 'process output incomplete or stderr not empty' });
          continue;
        }
        let originalCacheWitness;
        const observation = originalApi[index];
        if (!native && observation.name === name && observation.assessment.complete) {
          const record = observation.assessment.report;
          const stat = lstatSync(record.path);
          if (!stat.isFile() || stat.size !== record.bytes) fail('original API cache witness report size changed');
          const bytes = readFileSync(record.path);
          if (bytes.length !== record.bytes || sha(bytes) !== record.sha256) fail('original API cache witness report changed');
          const report = JSON.parse(bytes);
          if (report.configPath !== item.originalConfig) fail('original API cache witness config differs');
          originalCacheWitness = originalCacheWitnessReader(ts5, parseConfig(ts5, item.originalConfig).options, report);
        }
        const trace = parseResolutionTraceLines(readResolutionLines(capture.stdout.path, {
          expectedBytes: capture.stdout.bytes, expectedSha256: capture.stdout.sha256, maxBytes: maxOutputBytes,
        }), {
          compilerLibRoot: native ? nativeLib : originalLib, repoRoot, originalCacheWitness,
          rootFiles: item.rootFiles, ambientFiles: item.ambientTypes.map(t => t.original),
          ambientRequestMap: Object.fromEntries(item.ambientTypes.flatMap(t => [[t.requested, t.original], [t.candidate, t.original]])),
          ambientOrigins: [resolve(dirname(item.originalConfig), '__inferred type names__.ts'), resolve(dirname(item.config), '__inferred type names__.ts')],
          captureComplete: capture.complete && capture.stderr.bytes === 0,
        });
        parsed.push({ ...trace, fileEvidence: observedFileEvidence(trace.files) });
      } catch (error) { parsed.push({ complete: false, error: error instanceof Error ? error.message : 'resolution parser failed' }); }
    }
    let comparison;
    try {
      comparison = compareCapturedResolution(parsed[0], parsed[1]);
    }
    catch (error) { comparison = { complete: false, error: error instanceof Error ? error.message : 'resolution comparison failed' }; }
    const report = `${name}.resolution.json`;
    const reportText = `${JSON.stringify({ name, captures, parsed, comparison }, null, 2)}\n`;
    if (Buffer.byteLength(reportText) > 67108864) fail('resolution report exceeds64MiB');
    writeFileSync(resolve(output, report), reportText, { flag: 'wx' });
    resolutions.push({ name, report, captures, comparison,
      traceSummary: parsed.map(p => ({ complete: p.complete, error: p.error ?? null,
        cacheWitnessGroups: p.cacheWitnessGroups ?? null,
        edges: p.edges?.length ?? null, files: p.files?.length ?? null,
        ambientModuleEvents: p.ambientModules?.length ?? null, hashedFiles: p.fileEvidence?.length ?? null })) });
  }
  writeFileSync(resolve(output, 'resolution-result.json'), `${JSON.stringify({ schema: 'native-resolution-observation/v2',
    originalVersion: ts5.version, nativeVersion: pin.typescriptVersion, resolutions,
    limitations: ['Resolution observations only; original complete typecheck gates remain required.',
      'Compiler standard library differences are reported separately; matching paths do not establish matching file bytes or type diagnostics.'] }, null, 2)}\n`, { flag: 'wx' });
  // Library changes remain explicit evidence for review, even if all observed
  // project edges match. This independent job cannot accept a compiler switch.
  if (resolutions.some(r => !r.comparison.complete || r.comparison.projectEqual !== true)) process.exitCode = 1;
  const pilot = await captureOriginalPilot(output, originalApi, { ts: ts5, deadline: originalDiagnosticDeadline });
  if (!pilot.assessment.diagnosticCoverageComplete || pilot.assessment.diagnosticCount > 0) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { await main(); } catch (error) { console.error(error instanceof Error ? error.message : 'native candidate failed'); process.exitCode = 1; }
}
