/** Hosted diagnostic. Each mode replays the same original partition prefix
 * in its own process before changing the order of requests to the TS checker. */
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { assertIsolatedOriginalOutput, captureOriginalResolution, loadPinnedOriginalCompiler } from './native-original-resolution-capture.mjs';
import { sampleCheckerWork } from './original-checker-work.mjs';
import { captureEarlyDiagnostics, serializeDiagnostic } from './original-typecheck-partition.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const limits = { maxRoots: 20_000, maxFiles: 20_000, maxEdges: 100_000, maxFileBytes: 16 * 1024 * 1024,
  maxSourceBytes: 128 * 1024 * 1024, maxOutputBytes: 64 * 1024 * 1024 };
const targets = new Map([['v1', ['src/routes/v1/index.ts', 'v1Routes']], ['adminapi', ['src/routes/adminapi.ts', 'adminapiRoutes']]]);
const modes = ['semantic', 'overloads', 'controllers-first'];
const methods = new Set(['all', 'get', 'put', 'patch', 'post', 'delete', 'options', 'on', 'use', 'route']);

export function routeSites(ts, source, receiver) {
  const imports = new Map(), calls = [];
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !statement.moduleSpecifier.text?.startsWith('@/controllers/')) continue;
    const named = statement.importClause?.namedBindings;
    if (named && ts.isNamespaceImport(named)) imports.set(named.name.text, { module: statement.moduleSpecifier });
    if (named && ts.isNamedImports(named)) for (const element of named.elements) {
      imports.set(element.name.text, { module: statement.moduleSpecifier, name: (element.propertyName ?? element.name).text });
    }
  }
  function directController(arg) {
    if (ts.isIdentifier(arg)) {
      const binding = imports.get(arg.text);
      if (binding?.name) return binding;
    }
    if (ts.isPropertyAccessExpression(arg) && ts.isIdentifier(arg.expression)) {
      const binding = imports.get(arg.expression.text);
      if (binding && !binding.name) return { module: binding.module, name: arg.name.text };
    }
  }
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === receiver) {
      const method = node.expression.name.text;
      if (!methods.has(method)) throw new Error('unclassified route receiver method');
      const start = node.getStart(source);
      calls.push({ node, refs: node.arguments.map(directController).filter(Boolean), method, start, end: node.end,
        line: source.getLineAndCharacterOfPosition(start).line + 1 });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!calls.length || calls.length > 5000) throw new Error('unexpected registration count');
  return calls;
}

function workDelta(before, after) {
  return Object.fromEntries(Object.keys(before).map(key => [key, after[key] - before[key]]));
}

// Resolve imported symbols in their declaring modules. Querying the expression
// at the route argument itself could request its Hono contextual type.
function prewarmControllers(ts, checker, program, calls) {
  const modules = new Map(), seen = new Set(), rows = [];
  const sourceIndex = new Map(program.getSourceFiles().map((source, index) => [source, index]));
  for (const [callIndex, call] of calls.entries()) for (const [refIndex, ref] of call.refs.entries()) {
    const key = JSON.stringify([ref.module.text, ref.name]);
    if (seen.has(key)) continue;
    seen.add(key);
    const before = sampleCheckerWork(program);
    let exports = modules.get(ref.module.text);
    if (!exports) {
      const moduleSymbol = checker.getSymbolAtLocation(ref.module);
      if (!moduleSymbol) throw new Error('controller module symbol unavailable');
      exports = new Map(checker.getExportsOfModule(moduleSymbol).map(symbol => [symbol.name, symbol]));
      modules.set(ref.module.text, exports);
    }
    let symbol = exports.get(ref.name);
    if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    const decl = symbol?.valueDeclaration;
    if (!decl) throw new Error('controller value declaration unavailable');
    const signatures = checker.getSignaturesOfType(checker.getTypeOfSymbolAtLocation(symbol, decl), ts.SignatureKind.Call);
    for (const signature of signatures) checker.getReturnTypeOfSignature(signature);
    rows.push({ callIndex, refIndex, declarationSourceIndex: sourceIndex.get(decl.getSourceFile()),
      declarationStart: decl.getStart(), signatures: signatures.length,
      explicitReturnSignatures: signatures.filter(signature => signature.declaration?.type).length,
      work: workDelta(before, sampleCheckerWork(program)) });
  }
  return rows;
}

export function observeRoute({ ts, program, routeFile, receiver, mode }) {
  if (!modes.includes(mode)) throw new Error('unknown route work mode');
  const early = captureEarlyDiagnostics(ts, program);
  if (!early.semanticRequired || early.diagnostics.length) throw new Error('early diagnostics prevent route observation');
  const sources = program.getSourceFiles(), source = program.getSourceFile(routeFile), index = sources.indexOf(source);
  if (index < 0) throw new Error('original route missing');
  const calls = routeSites(ts, source, receiver);
  const prefix = [];
  for (let i = index % 16; i < index; i += 16) {
    program.getSemanticDiagnostics(sources[i]);
    prefix.push(i);
  }
  const checker = program.getTypeChecker(), initial = sampleCheckerWork(program);
  const controllers = mode === 'controllers-first' ? prewarmControllers(ts, checker, program, calls) : [];
  const sourceIndex = new Map(sources.map((s, i) => [s, i]));
  const afterControllers = sampleCheckerWork(program), registrations = [];
  for (const { node, method, start, end, line, refs } of calls) {
    const row = { method, start, end, line, directControllerArguments: refs.length };
    if (mode !== 'semantic') {
      const before = sampleCheckerWork(program);
      const declaration = checker.getResolvedSignature(node)?.declaration;
      row.work = workDelta(before, sampleCheckerWork(program));
      row.honoDeclaration = Boolean(declaration?.getSourceFile().fileName.includes('/node_modules/hono/dist/types/'));
      if (row.honoDeclaration) {
        row.overloadSourceIndex = sourceIndex.get(declaration.getSourceFile());
        row.overloadStart = declaration.getStart();
      }
    }
    registrations.push(row);
  }
  const afterOverloads = sampleCheckerWork(program);
  const diagnostics = program.getSemanticDiagnostics(source);
  const afterSemantic = sampleCheckerWork(program);
  return { mode, routeTextSha256: hash(source.text), sourceIndex: index, partition: index % 16, prefix,
    sourceOrderSha256: hash(JSON.stringify(early.files)), initial, registrations, controllers,
    phases: { controllers: workDelta(initial, afterControllers), overloads: workDelta(afterControllers, afterOverloads),
      semantic: workDelta(afterOverloads, afterSemantic), total: workDelta(initial, afterSemantic) },
    diagnostics: { count: diagnostics.length, sha256: hash(JSON.stringify(diagnostics.map(serializeDiagnostic))) } };
}

export function compareRouteModes(reports) {
  if (reports.length !== modes.length) throw new Error('missing route mode report');
  const baseline = reports[0];
  for (const [index, report] of reports.entries()) {
    const observations = [report.observation, baseline.observation];
    if (report.schema !== 'original-route-work/v1' || report.observation.mode !== modes[index]
        || !['commit', 'target', 'inputSha256', 'roots', 'files'].every(key => report[key] === baseline[key])
        || !['routeTextSha256', 'sourceIndex', 'partition', 'prefix', 'sourceOrderSha256', 'diagnostics']
          .every(key => isDeepStrictEqual(observations[0][key], observations[1][key]))
        || !['instantiations', 'types', 'symbols'].every(key => observations[0].initial[key] === observations[1].initial[key])
        || !isDeepStrictEqual(...observations.map(o => o.registrations.map(({ method, start, end, line, directControllerArguments }) =>
          [method, start, end, line, directControllerArguments])))) throw new Error('route comparison inputs or diagnostics differ');
  }
  return reports.map(({ observation: o }) => ({ mode: o.mode, calls: o.registrations.length,
    honoDeclarations: o.registrations.filter(row => row.honoDeclaration).length, controllerRequests: o.controllers.length,
    diagnostics: o.diagnostics.count, phases: o.phases }));
}

function main() {
  const worker = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'linux' || process.arch !== 'x64'
      || !process.env.GITHUB_WORKSPACE || !process.env.RUNNER_TEMP || !/^[0-9a-f]{40}$/.test(process.env.GITHUB_SHA ?? '')
      || realpathSync(process.env.GITHUB_WORKSPACE) !== realpathSync(resolve(worker, '..'))) throw new Error('hosted workspace required');
  const [target, mode, ...extra] = process.argv.slice(2);
  if (extra.length || !targets.has(target) || ![...modes, 'compare'].includes(mode)) throw new Error('invalid route selection');
  const temp = realpathSync(process.env.RUNNER_TEMP);
  assertIsolatedOriginalOutput(realpathSync(resolve(worker, '..')), temp, temp);
  const path = m => join(temp, `original-route-${target}-${m}.json`);
  if (mode === 'compare') {
    const summary = compareRouteModes(modes.map(m => JSON.parse(readFileSync(path(m), 'utf8'))));
    process.stdout.write(JSON.stringify({ target, summary, fullConfigurationCheckComplete: false }) + '\n');
    return;
  }
  const { ts, identity } = loadPinnedOriginalCompiler();
  const [file, receiver] = targets.get(target);
  let observation;
  const input = captureOriginalResolution({ ts, compilerIdentity: identity, configPath: join(worker, 'tsconfig.json'), limits,
    observeProgram(program) { observation = observeRoute({ ts, program, routeFile: join(worker, file), receiver, mode }); } });
  const report = { schema: 'original-route-work/v1', commit: process.env.GITHUB_SHA, target, roots: input.roots.length,
    files: input.files.length, inputSha256: hash(JSON.stringify(input)), observation, fullConfigurationCheckComplete: false };
  writeFileSync(path(mode), JSON.stringify(report) + '\n', { flag: 'wx', mode: 0o600 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // The diagnostic deals in source and inferred types. Keep raw diagnostics,
  // source text and arbitrary exception messages out of hosted logs.
  try { main(); } catch { process.stderr.write('Original route observation failed\n'); process.exitCode = 1; }
}
