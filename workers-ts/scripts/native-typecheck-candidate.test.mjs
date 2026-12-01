import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { prepareCandidateConfigs } from './native-typecheck-candidate.mjs';

const ts5 = createRequire(import.meta.url)('typescript');
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'native-type-config-'));
  const worker = join(root, 'worker'), front = join(root, 'front');
  for (const dir of [join(worker, 'src'), join(worker, 'runtime'), join(front, 'src'),
    join(worker, 'node_modules', '@types', 'fixture-ambient'), join(worker, 'node_modules', '@types', 'intruder')]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(worker, 'src', 'a.ts'), 'export const a = 1;\n');
  writeFileSync(join(worker, 'src', 'excluded.ts'), 'export const excluded = 1;\n');
  writeFileSync(join(worker, 'runtime', 'r.ts'), 'export const r = 1;\n');
  writeFileSync(join(front, 'src', 'b.ts'), 'export const b = 1;\n');
  writeFileSync(join(worker, 'node_modules', '@types', 'fixture-ambient', 'index.d.ts'), 'declare const fixtureAmbient: string;\n');
  writeFileSync(join(worker, 'node_modules', '@types', 'intruder', 'index.d.ts'), 'declare const intruder: string;\n');
  const shared = { compilerOptions: { strict: true, noUnusedLocals: true, noUnusedParameters: true,
    noImplicitOverride: true, noFallthroughCasesInSwitch: true, skipLibCheck: true,
    target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', types: ['fixture-ambient'], baseUrl: '.',
    paths: { '@/*': ['src/*'], '*': ['fallback/*'] } } };
  writeFileSync(join(worker, 'base.json'), JSON.stringify(shared));
  const unit = join(worker, 'unit.json'), runtime = join(worker, 'runtime.json');
  writeFileSync(unit, JSON.stringify({ extends: './base.json', include: ['src/**/*.ts', '../front/src/**/*.ts'], exclude: ['src/excluded.ts'] }));
  writeFileSync(runtime, JSON.stringify({ extends: './base.json', include: ['runtime/**/*.ts'], exclude: ['src/**/*.ts'] }));
  return { root, worker, unit, runtime, output: join(root, 'output'), dispose: () => rmSync(root, { recursive: true, force: true }) };
}
const args = f => ({ unitConfig: f.unit, runtimeConfig: f.runtime, outputDir: f.output, repoRoot: f.root });

test('projects two complete root sets, absolute aliases and ordered original-baseUrl fallback', () => {
  const f = fixture();
  try {
    const result = prepareCandidateConfigs(args(f), ts5);
    assert.deepEqual(result.map(x => x.roots), [2, 1]);
    const unit = JSON.parse(readFileSync(result[0].config, 'utf8'));
    const runtime = JSON.parse(readFileSync(result[1].config, 'utf8'));
    assert.equal(unit.extends, f.unit);
    assert.equal(runtime.extends, f.runtime);
    assert.deepEqual(Object.keys(unit.compilerOptions), ['baseUrl', 'paths', 'rootDir', 'types']);
    assert.equal(unit.compilerOptions.baseUrl, null);
    assert.equal(unit.compilerOptions.rootDir, f.root);
    assert.deepEqual(unit.compilerOptions.paths['@/*'], [resolve(f.worker, 'src/*')]);
    assert.deepEqual(unit.compilerOptions.paths['*'], [resolve(f.worker, 'fallback/*'), resolve(f.worker, '*')]);
    const expectedAmbient = resolve(f.worker, 'node_modules/@types/fixture-ambient/index.d.ts');
    assert.deepEqual(unit.compilerOptions.types, [expectedAmbient]);
    assert.deepEqual(result[0].ambientTypes, [{ requested: 'fixture-ambient', original: expectedAmbient, candidate: expectedAmbient }]);
    assert.equal(result[0].rootsSha256, result[0].originalRootsSha256);
    assert.deepEqual(runtime.compilerOptions, unit.compilerOptions);
    assert.throws(() => prepareCandidateConfigs(args(f), ts5)); // Never overwrite an existing candidate.
  } finally { f.dispose(); }
});

for (const mutation of ['root set', 'strict option', 'ambient types']) {
  test(`rejects a candidate whose ${mutation} differs from its original`, () => {
    const f = fixture();
    try {
      const fake = { ...ts5, getParsedCommandLineOfConfigFile(file, ...rest) {
        const parsed = ts5.getParsedCommandLineOfConfigFile(file, ...rest);
        if (parsed && file.endsWith('unit.candidate.json')) {
          if (mutation === 'root set') parsed.fileNames = parsed.fileNames.slice(1);
          if (mutation === 'strict option') parsed.options.strict = false;
          if (mutation === 'ambient types') parsed.options.types = [...parsed.options.types, resolve(f.worker, 'node_modules/@types/intruder/index.d.ts')];
        }
        return parsed;
      } };
      assert.throws(() => prepareCandidateConfigs(args(f), fake), /candidate (root set|compiler options|path projection) differ/);
    } finally { f.dispose(); }
  });
}

test('rejects missing original baseUrl instead of inventing a resolution policy', () => {
  const f = fixture();
  try {
    const base = join(f.worker, 'base.json');
    const config = JSON.parse(readFileSync(base, 'utf8'));
    delete config.compilerOptions.baseUrl;
    writeFileSync(base, JSON.stringify(config));
    assert.throws(() => prepareCandidateConfigs(args(f), ts5), /original absolute baseUrl required/);
  } finally { f.dispose(); }
});

test('rejects implicit ambient discovery rather than changing its lookup roots', () => {
  const f = fixture();
  try {
    const base = join(f.worker, 'base.json');
    const config = JSON.parse(readFileSync(base, 'utf8'));
    delete config.compilerOptions.types;
    writeFileSync(base, JSON.stringify(config));
    assert.throws(() => prepareCandidateConfigs(args(f), ts5), /explicit ambient types required/);
  } finally { f.dispose(); }
});
