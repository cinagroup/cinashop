import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { captureResolutionProcess, readResolutionLines } from './native-resolution-process.mjs';
import { parseResolutionTraceLines, compareResolutionTraces } from './native-resolution-compare.mjs';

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

async function main() {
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
        const trace = parseResolutionTraceLines(readResolutionLines(capture.stdout.path, {
          expectedBytes: capture.stdout.bytes, expectedSha256: capture.stdout.sha256, maxBytes: maxOutputBytes,
        }), {
          compilerLibRoot: native ? nativeLib : originalLib, repoRoot,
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
      comparison = compareResolutionTraces(parsed[0], parsed[1]);
      const snapshots = parsed.map(p => p.fileEvidence?.filter(f => f.category === 'project')
        .map(({ path, realpath, bytes, sha256 }) => ({ path, realpath, bytes, sha256 }))
        .sort((a, b) => a.path.localeCompare(b.path)));
      const projectContentEqual = !!snapshots[0] && !!snapshots[1] && isDeepStrictEqual(snapshots[0], snapshots[1]);
      comparison = { ...comparison, projectContentEqual,
        projectEqual: comparison.projectEqual === true && projectContentEqual,
        equal: comparison.equal === true && projectContentEqual };
    }
    catch (error) { comparison = { complete: false, error: error instanceof Error ? error.message : 'resolution comparison failed' }; }
    const report = `${name}.resolution.json`;
    const reportText = `${JSON.stringify({ name, captures, parsed, comparison }, null, 2)}\n`;
    if (Buffer.byteLength(reportText) > 67108864) fail('resolution report exceeds64MiB');
    writeFileSync(resolve(output, report), reportText, { flag: 'wx' });
    resolutions.push({ name, report, captures, comparison,
      traceSummary: parsed.map(p => ({ complete: p.complete, error: p.error ?? null,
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
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { await main(); } catch (error) { console.error(error instanceof Error ? error.message : 'native candidate failed'); process.exitCode = 1; }
}
