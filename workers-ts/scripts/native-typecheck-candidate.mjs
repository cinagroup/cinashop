import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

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
  const fallback = resolve(options.baseUrl, '*');
  paths['*'] = [...(paths['*'] ?? [])];
  if (!paths['*'].includes(fallback)) paths['*'].push(fallback);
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
    results.push(Object.freeze({ config: target, roots: parsed.fileNames.length,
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

function main() {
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
  const ts5 = createRequire(import.meta.url)('typescript');
  if (!/^5\./.test(ts5.version)) fail('original TypeScript 5 config API required');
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
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { main(); } catch (error) { console.error(error instanceof Error ? error.message : 'native candidate failed'); process.exitCode = 1; }
}
