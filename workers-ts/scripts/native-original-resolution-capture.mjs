import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { lstatSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const worker = resolve(here, '..');
const require = createRequire(import.meta.url);
const sha = value => createHash('sha256').update(value).digest('hex');
const fail = message => { throw new Error(`original resolution capture: ${message}`); };
const HARD = Object.freeze({ maxRoots: 20_000, maxFiles: 20_000, maxEdges: 100_000,
  maxFileBytes: 16 * 1024 * 1024, maxSourceBytes: 128 * 1024 * 1024, maxOutputBytes: 64 * 1024 * 1024 });
const TYPESCRIPT_JS_SHA256 = '3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675';

function budgets(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('explicit limits required');
  const keys = Object.keys(HARD);
  if (Object.keys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k))) fail('exact limits required');
  for (const k of keys) if (!Number.isSafeInteger(value[k]) || value[k] < 1 || value[k] > HARD[k]) fail(`invalid ${k}`);
  return { ...value };
}

// Tagged representation preserves undefined versus null and every own field in
// the compiler's resolved identity, including internal originalPath/peer IDs.
function tagged(value, depth = 0) {
  if (depth > 16) fail('identity depth exceeded');
  if (value === undefined) return { kind: 'undefined' };
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(v => tagged(v, depth + 1));
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) fail('unsupported identity value');
  if (Object.getOwnPropertySymbols(value).length) fail('symbol identity field');
  return Object.fromEntries(Object.getOwnPropertyNames(value).sort().map(key => {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d || !('value' in d)) fail('accessor identity field');
    return [key, tagged(d.value, depth + 1)];
  }));
}
function rawMode(value, ts) {
  if (value === undefined) return { rawModeDefined: false, rawMode: null };
  if (value !== ts.ModuleKind.CommonJS && value !== ts.ModuleKind.ESNext) fail('unknown resolution mode');
  return { rawModeDefined: true, rawMode: value };
}
function absolute(value, description) {
  if (typeof value !== 'string' || !isAbsolute(value)) fail(`${description} must be absolute`);
  return resolve(value);
}
/** Complete own-option snapshot. The TS configFile AST is represented by the
 * original source path and source text digest; the report also hashes all
 * config/extends files actually read by TS. */
export function snapshotOriginalOptions(input, configPath) {
  configPath = absolute(configPath, 'configPath');
  if (!input || typeof input !== 'object' || Object.getOwnPropertySymbols(input).length) fail('invalid compiler options');
  const options = {};
  for (const key of Object.getOwnPropertyNames(input).sort()) {
    const d = Object.getOwnPropertyDescriptor(input, key);
    if (!d || !('value' in d)) fail('accessor compiler option');
    let value;
    if (key === 'configFile') {
      const source = d.value;
      if (!source || typeof source.text !== 'string' || absolute(source.fileName, 'configFile') !== configPath) fail('configFile source differs');
      value = { kind: 'configSourceFile', path: configPath, textSha256: sha(Buffer.from(source.text, 'utf8')) };
    } else value = tagged(d.value);
    options[key] = { enumerable: d.enumerable, configurable: d.configurable, writable: d.writable, value };
  }
  return options;
}
// Matches the installed TS 5.9.3 sys.readFile BOM decoding exactly, while
// deriving both parsed text and hash from the same physical read.
function configText(bytes) {
  if (bytes.length >= 2 && bytes[0] === 254 && bytes[1] === 255) {
    const copy = Buffer.from(bytes.subarray(0, bytes.length & ~1));
    copy.swap16(); return copy.toString('utf16le', 2);
  }
  if (bytes.length >= 2 && bytes[0] === 255 && bytes[1] === 254) return bytes.toString('utf16le', 2);
  if (bytes.length >= 3 && bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191) return bytes.toString('utf8', 3);
  return bytes.toString('utf8');
}
function installedCompiler() {
  const main = realpathSync(require.resolve('typescript'));
  const pkgPath = realpathSync(require.resolve('typescript/package.json'));
  const mainBytes = readFileSync(main), pkgBytes = readFileSync(pkgPath);
  const pkg = JSON.parse(pkgBytes.toString('utf8'));
  if (pkg.name !== 'typescript' || pkg.version !== '5.9.3' || sha(mainBytes) !== TYPESCRIPT_JS_SHA256)
    fail('installed TypeScript source does not match the 5.9.3 pin');
  const ts = require('typescript');
  if (ts.version !== '5.9.3') fail('loaded TypeScript version differs');
  return { ts, identity: { version: ts.version, main, mainBytes: mainBytes.length, mainSha256: sha(mainBytes),
    packagePath: pkgPath, packageBytes: pkgBytes.length, packageSha256: sha(pkgBytes) } };
}

/** Diagnostic capture of the ORIGINAL config. It does not change options, emit,
 * or replace the required typecheck. The caller must use an independently
 * bounded process and must not call this on an untrusted project. */
export function captureOriginalResolution({ ts, configPath, limits, compilerIdentity }) {
  const cap = budgets(limits);
  configPath = absolute(configPath, 'configPath');
  if (!ts || ts.version !== '5.9.3' || typeof ts.createProgram !== 'function' || !ts.sys) fail('TypeScript 5.9.3 API required');
  const configErrors = [], configReads = new Map(); let configBytes = 0;
  const parsed = ts.getParsedCommandLineOfConfigFile(configPath, {}, {
    ...ts.sys, onUnRecoverableConfigFileDiagnostic: d => configErrors.push(d),
    readFile: path => {
      let bytes;
      try {
        const size = statSync(path).size;
        if (size > cap.maxFileBytes) fail('config budget exceeded');
        bytes = readFileSync(path);
      } catch (error) {
        if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return undefined;
        throw error;
      }
      const file = absolute(path, 'config source'), realpath = realpathSync(file);
      if (bytes.length > cap.maxFileBytes || (configReads.size >= cap.maxFiles && !configReads.has(file))) fail('config budget exceeded');
      const entry = { path: file, realpath, bytes: bytes.length, sha256: sha(bytes) };
      if (configReads.has(file) && JSON.stringify(configReads.get(file)) !== JSON.stringify(entry)) fail('config changed during parsing');
      if (!configReads.has(file)) configBytes += bytes.length;
      if (configBytes > cap.maxSourceBytes) fail('config byte budget exceeded');
      configReads.set(file, entry);
      return configText(bytes);
    },
  });
  if (!parsed || configErrors.length || parsed.errors.length) fail('original config parse failed');
  const roots = parsed.fileNames.map(name => absolute(name, 'root')).sort();
  if (!roots.length || roots.length > cap.maxRoots || new Set(roots).size !== roots.length) fail('invalid or excessive roots');
  if (!Array.isArray(parsed.options.types) || !parsed.options.types.length ||
      parsed.options.types.some(name => typeof name !== 'string' || !name) ||
      new Set(parsed.options.types).size !== parsed.options.types.length) fail('explicit unique ambient types required');
  if (!configReads.has(configPath)) fail('original config source not observed');
  const options = snapshotOriginalOptions(parsed.options, configPath);
  const host = ts.createCompilerHost(parsed.options, true);
  const initialGetSource = host.getSourceFile.bind(host);
  const observed = new Map(); let sourceBytes = 0;
  host.getSourceFile = (...args) => {
    try { if (statSync(args[0]).size > cap.maxFileBytes) fail('source file exceeds budget'); }
    catch (error) { if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') throw error; }
    const source = initialGetSource(...args);
    if (source) {
      const path = absolute(source.fileName, 'source');
      const count = Buffer.byteLength(source.text, 'utf8');
      if (count > cap.maxFileBytes) fail('source file exceeds budget');
      const digest = sha(Buffer.from(source.text, 'utf8'));
      if (observed.has(path) && observed.get(path) !== digest) fail('source changed during program creation');
      if (!observed.has(path)) { observed.set(path, digest); sourceBytes += count; }
      if (observed.size > cap.maxFiles || sourceBytes > cap.maxSourceBytes) fail('source budget exceeded');
    }
    return source;
  };
  const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options, projectReferences: parsed.projectReferences, host });
  if (!isDeepStrictEqual(options, snapshotOriginalOptions(program.getCompilerOptions(), configPath))) fail('program compiler options differ');
  for (const name of ['forEachResolvedModule', 'forEachResolvedTypeReferenceDirective', 'getAutomaticTypeDirectiveResolutions'])
    if (typeof program[name] !== 'function') fail(`required pinned internal API missing: ${name}`);
  const edges = []; let undefinedModes = 0;
  function add(kind, result, request, mode, filePath) {
    if (typeof request !== 'string' || !request) fail('missing resolution request');
    const from = absolute(filePath, 'resolution origin');
    const modeFields = rawMode(mode, ts); if (!modeFields.rawModeDefined) undefinedModes++;
    const field = kind === 'module' ? 'resolvedModule' : 'resolvedTypeReferenceDirective';
    if (!result || typeof result !== 'object' || !(field in result)) fail('invalid resolution record');
    const resolved = result[field];
    if (resolved !== undefined && (!resolved || typeof resolved !== 'object')) fail('invalid resolved identity');
    edges.push({ kind, from, request, ...modeFields, resolved: resolved === undefined ? null : tagged(resolved) });
    if (edges.length > cap.maxEdges) fail('resolution edge budget exceeded');
  }
  program.forEachResolvedModule((result, request, mode, filePath) => add('module', result, request, mode, filePath));
  program.forEachResolvedTypeReferenceDirective((result, request, mode, filePath) => add('type', result, request, mode, filePath));
  const ambientMap = program.getAutomaticTypeDirectiveResolutions();
  if (!ambientMap || typeof ambientMap.forEach !== 'function') fail('automatic ambient resolutions missing');
  const ambient = [];
  ambientMap.forEach((result, request, mode) => {
    if (typeof request !== 'string' || !request || !result || typeof result !== 'object' || !('resolvedTypeReferenceDirective' in result))
      fail('invalid ambient record');
    const modeFields = rawMode(mode, ts); if (!modeFields.rawModeDefined) undefinedModes++;
    const resolved = result.resolvedTypeReferenceDirective;
    if (resolved !== undefined && (!resolved || typeof resolved !== 'object')) fail('invalid resolved ambient identity');
    ambient.push({ request, ...modeFields, resolved: resolved === undefined ? null : tagged(resolved) });
    if (edges.length + ambient.length > cap.maxEdges) fail('resolution edge budget exceeded');
  });
  if (ambient.length !== parsed.options.types.length || parsed.options.types.some(name => !ambient.some(item => item.request === name)))
    fail('ambient resolution set differs from explicit types');
  const files = program.getSourceFiles().map(source => {
    const path = absolute(source.fileName, 'source file'), realpath = realpathSync(path), stat = statSync(realpath);
    if (!stat.isFile() || stat.size > cap.maxFileBytes) fail('source file missing or excessive');
    const bytes = readFileSync(realpath);
    if (bytes.length !== stat.size || configText(bytes) !== source.text || observed.get(path) !== sha(Buffer.from(source.text, 'utf8')))
      fail('source changed or was not observed');
    return { path, realpath, bytes: bytes.length, sha256: sha(bytes) };
  }).sort((a, b) => a.path.localeCompare(b.path));
  if (files.length !== observed.size || files.length > cap.maxFiles || new Set(files.map(file => file.path)).size !== files.length)
    fail('source file inventory mismatch');
  const sum = files.reduce((n, file) => n + file.bytes, 0);
  if (sum > cap.maxSourceBytes) fail('physical source budget exceeded');
  const edgeKey = item => JSON.stringify([item.kind, item.from, item.request, item.rawModeDefined, item.rawMode]);
  edges.sort((a, b) => edgeKey(a).localeCompare(edgeKey(b)));
  if (new Set(edges.map(edgeKey)).size !== edges.length) fail('duplicate resolution identity');
  ambient.sort((a, b) => a.request.localeCompare(b.request));
  const configSources = [...configReads.values()].sort((a, b) => a.path.localeCompare(b.path));
  for (const source of configSources) {
    const bytes = readFileSync(source.realpath);
    if (bytes.length !== source.bytes || sha(bytes) !== source.sha256) fail('config changed after parsing');
  }
  const result = { schema: 'original-resolution-capture/v1', compiler: compilerIdentity ?? null, configPath, configSources,
    roots, rootsSha256: sha(Buffer.from(JSON.stringify(roots))), options, explicitTypes: [...parsed.options.types],
    files, edges, ambient, undefinedModeCount: undefinedModes,
    limitations: ['Diagnostic observation only; no typecheck diagnostics were evaluated.',
      'Config AST is represented by exact config/extends identities, not serialized AST.',
      'Resolution wrapper lookup locations and diagnostics are not captured; resolved identities and unresolved states are.',
      'Undefined raw mode is preserved; no native compiler equivalence is inferred.'] };
  if (Buffer.byteLength(JSON.stringify(result), 'utf8') > cap.maxOutputBytes) fail('output budget exceeded');
  return result;
}

/** All arguments are canonical paths supplied by the CI entry point. Kept
 * separate so isolation policy can be tested without entering a project. */
export function assertIsolatedOriginalOutput(repoRoot, temp, parent) {
  for (const value of [repoRoot, temp, parent]) absolute(value, 'CI directory');
  const within = (root, value) => {
    const part = relative(root, value);
    return part === '' || part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part);
  };
  if (within(repoRoot, temp) || within(temp, repoRoot)) fail('RUNNER_TEMP overlaps repository');
  if (!within(temp, parent) || within(repoRoot, parent)) fail('output outside isolated RUNNER_TEMP');
}

function main() {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'linux' || process.arch !== 'x64' ||
      !process.env.RUNNER_TEMP || !process.env.GITHUB_WORKSPACE) fail('CI Linux x64 runner required');
  const repoRoot = realpathSync(resolve(worker, '..'));
  if (realpathSync(process.env.GITHUB_WORKSPACE) !== repoRoot) fail('CI workspace differs from original repository');
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== '--config' || args[2] !== '--output') fail('expected --config <original worker config> --output <new file>');
  const configPath = absolute(args[1], 'config');
  if (![resolve(worker, 'tsconfig.json'), resolve(worker, 'tsconfig.runtime-test.json')].includes(configPath)) fail('unexpected original config');
  if (lstatSync(configPath).isSymbolicLink() || !lstatSync(configPath).isFile()) fail('invalid original config');
  const output = absolute(args[3], 'output'), temp = realpathSync(process.env.RUNNER_TEMP);
  const parent = realpathSync(dirname(output));
  assertIsolatedOriginalOutput(repoRoot, temp, parent);
  const { ts, identity } = installedCompiler();
  const report = captureOriginalResolution({ ts, configPath, compilerIdentity: identity, limits: HARD });
  const bytes = Buffer.from(JSON.stringify(report) + '\n');
  if (bytes.length > HARD.maxOutputBytes) fail('output exceeds budget');
  writeFileSync(resolve(parent, output.slice(dirname(output).length + 1)), bytes, { flag: 'wx', mode: 0o600 });
  process.stdout.write(JSON.stringify({ schema: 'original-resolution-capture-summary/v1', output, sha256: sha(bytes),
    bytes: bytes.length, configPath, rootsSha256: report.rootsSha256, rootCount: report.roots.length,
    sourceCount: report.files.length, edgeCount: report.edges.length, ambientCount: report.ambient.length,
    undefinedModeCount: report.undefinedModeCount }) + '\n');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); } catch (error) { process.stderr.write(`${error instanceof Error ? error.message : 'capture failed'}\n`); process.exitCode = 1; }
}
