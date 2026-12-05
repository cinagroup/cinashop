import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

function parse(config) {
  const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, {
    ...ts.sys, onUnRecoverableConfigFileDiagnostic(d) { throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n')); },
  });
  if (!parsed || parsed.errors.length) throw new Error('Cannot parse ' + config + ': ' +
    (parsed?.errors.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n') ?? 'missing configuration'));
  return parsed;
}

function ambientTypes(config, options) {
  return options.types.map(name => {
    const resolved = ts.resolveTypeReferenceDirective(name, config, options, ts.sys).resolvedTypeReferenceDirective;
    if (!resolved) throw new Error('Cannot resolve original ambient type ' + name);
    return resolved.resolvedFileName;
  });
}

// Ask the installed compiler for the full local transitive source set. This
// step resolves real imports, aliases, type directives and triple-slash paths.
// It does not request diagnostics, emit declarations or run service code.
function closure(inputs, options, repository) {
  const program = ts.createProgram([...new Set(inputs)], options);
  const files = new Set();
  for (const source of program.getSourceFiles()) {
    const path = resolve(source.fileName);
    if (program.isSourceFileDefaultLibrary(source) || path.split(sep).includes('node_modules')) continue;
    if (!path.startsWith(repository + sep)) throw new Error('Resolved input outside checkout: ' + path);
    files.add(path);
  }
  return files;
}

function writeConfig(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}

// The original roots still own every script, unit or runtime test, and the
// generated Wrangler declarations. Separate producers check implementations
// before the original root profiles consume their emitted declarations.
export function generate(worker, profile) {
  if (profile !== 'unit' && profile !== 'runtime') throw new Error('Expected unit or runtime');
  const lock = JSON.parse(readFileSync(join(worker, 'package-lock.json'), 'utf8'));
  assert.equal(ts.version, lock.packages['node_modules/typescript'].version);
  assert.match(ts.version, /^5\./);
  const original = join(worker, profile === 'unit' ? 'tsconfig.json' : 'tsconfig.runtime-test.json');
  const baseline = parse(original);
  assert.equal(baseline.options.noEmit, true);
  assert.equal(baseline.projectReferences?.length ?? 0, 0, 'review original project references');
  const repository = dirname(worker);
  const directory = mkdtempSync(join(worker, '.ts5-reference-' + profile + '-'));
  const ambient = baseline.fileNames.filter(p => /\.d\.[cm]?ts$/.test(p));
  assert(ambient.includes(join(worker, 'worker-configuration.d.ts')), 'original WorkerBindings declaration missing');
  const production = baseline.fileNames.filter(p => p.startsWith(join(worker, 'src') + sep));
  assert(production.length > 0, 'original production sources missing');

  const owned = new Set(), references = [];
  const stages = [
    // Keeping all original ambient files includes Wrangler's real src/index
    // import and everything it reaches. This first project may still exhaust
    // the heap; its compiler failure is part of the diagnostic.
    ['runtime-entry', ambient],
    ['maintenance', production.filter(p => p.startsWith(join(worker, 'src', 'migrations') + sep))],
    ['remaining-production', production],
  ];
  const types = ambientTypes(original, baseline.options);
  for (const [name, inputs] of stages) {
    console.log(profile + ' resolving ' + name);
    const reachable = closure([...ambient, ...inputs], baseline.options, repository);
    const additional = [...reachable].filter(p => !owned.has(p));
    if (!additional.length) continue;
    const path = join(directory, name + '.json');
    const files = [...new Set([...ambient, ...additional])].sort();
    writeConfig(path, {
      extends: original, include: [], files, references: [...references],
      compilerOptions: {
        composite: true, declaration: true, emitDeclarationOnly: true, noEmit: false, noEmitOnError: true,
        rootDir: repository, outDir: join(directory, name), tsBuildInfoFile: join(directory, name + '.tsbuildinfo'),
      },
    });
    const producer = parse(path);
    assert.deepEqual([...producer.fileNames].sort(), files);
    assert.deepEqual(ambientTypes(path, producer.options), types);
    for (const file of additional) owned.add(file);
    references.push({ path });
    console.log(profile + ' ' + name + ': ' + additional.length + ' newly owned files');
  }
  assert(production.every(p => owned.has(p)), 'production source absent from producer ownership');
  writeConfig(join(directory, 'build.json'), { files: [], references });
  const root = join(directory, 'root.json');
  writeConfig(root, { extends: original, references });
  const candidate = parse(root);
  assert.deepEqual([...candidate.fileNames].sort(), [...baseline.fileNames].sort());
  const comparable = ({ configFilePath, ...rest }) => rest;
  assert.deepEqual(comparable(candidate.options), comparable(baseline.options));
  assert.deepEqual(ambientTypes(root, candidate.options), types);
  console.log(profile + ': ' + candidate.fileNames.length + ' original roots, ' + references.length +
    ' producer projects, TypeScript ' + ts.version + ', diagnostic ' + relative(worker, directory));
  return directory;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.env.GITHUB_ACTIONS !== 'true') throw new Error('Full Worker project resolution must run in GitHub Actions');
  const directory = generate(process.cwd(), process.argv[2]);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'directory=' + relative(process.cwd(), directory) + '\n');
}
