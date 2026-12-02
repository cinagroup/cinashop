import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';
import { generate } from './ts5-reference-diagnostic.mjs';

const require = createRequire(import.meta.url);
const compiler = require.resolve('typescript/bin/tsc');
const modules = dirname(dirname(dirname(compiler)));

test('both original roots consume built declarations and preserve producer and consumer diagnostics', t => {
  const repo = mkdtempSync(join(tmpdir(), 'worker-ts5-refs-')), worker = join(repo, 'workers-ts');
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const put = (file, data) => {
    const path = join(worker, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
    return path;
  };
  put('package-lock.json', JSON.stringify({ packages: { 'node_modules/typescript': { version: ts.version } } }));
  symlinkSync(modules, join(worker, 'node_modules'), 'dir');
  put('tsconfig.json', JSON.stringify({
    compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true,
      noEmit: true, skipLibCheck: true, types: ['node'], baseUrl: '.', paths: { '@/*': ['src/*'] } },
    include: ['worker-configuration.d.ts', 'src/**/*.ts', 'test/**/*.ts'], exclude: ['test/runtime'],
  }));
  put('tsconfig.runtime-test.json', JSON.stringify({ extends: './tsconfig.json',
    compilerOptions: { types: ['node', '@cloudflare/workers-types/experimental'] },
    include: ['worker-configuration.d.ts', 'src/**/*.ts', 'test/runtime/**/*.ts'], exclude: ['node_modules'] }));
  put('worker-configuration.d.ts', 'interface WorkerBindings { module: typeof import("./src/index"); account: string }');
  put('../view/common/identity.ts', 'export type Identity = number;');
  const core = put('src/index.ts', 'import type { Identity } from "../../view/common/identity";\n' +
    'export function count(): Identity { return 1; }\n');
  put('src/migrations/record.ts', 'import { count } from "@/index"; export function record(_: WorkerBindings) { return count(); }');
  put('src/report.ts', 'export { record } from "./migrations/record";');
  const good = 'import { record } from "@/report"; declare const env: WorkerBindings; export const n: number = record(env);';
  for (const profile of ['unit', 'runtime']) {
    const scenario = put(profile === 'unit' ? 'test/result.ts' : 'test/runtime/result.ts', good);
    const directory = generate(worker, profile);
    const invoke = args => {
      const result = spawnSync(process.execPath, [compiler, ...args, '--pretty', 'false'], { cwd: worker, encoding: 'utf8' });
      assert.ifError(result.error);
      return { status: result.status, text: result.stdout + result.stderr };
    };
    const build = () => invoke(['-b', join(directory, 'build.json'), '--force', '--stopBuildOnErrors']);
    const root = () => invoke(['-p', join(directory, 'root.json'), '--noEmit', '--listFiles']);
    const initial = build();
    assert.equal(initial.status, 0, initial.text);
    const checked = root();
    assert.equal(checked.status, 0, checked.text);
    for (const [stage, file] of [['runtime-entry', 'index'], ['maintenance', 'migrations/record'], ['remaining-production', 'report']]) {
      assert(checked.text.split('\n').includes(join(directory, stage, 'workers-ts/src', file + '.d.ts')));
      assert(!checked.text.split('\n').includes(join(worker, 'src', file + '.ts')));
    }
    assert(checked.text.split('\n').includes(scenario), 'original consumer test must be checked as source');
    writeFileSync(scenario, good.replace('n: number', 'n: string'));
    const crossed = root();
    assert.notEqual(crossed.status, 0); assert.match(crossed.text, /result\.ts\(1,\d+\): error TS2322/);
    writeFileSync(scenario, good);
    const original = readFileSync(core, 'utf8');
    writeFileSync(core, original.replace('return 1', 'return "bad"'));
    const broken = build();
    assert.notEqual(broken.status, 0); assert.match(broken.text, /index\.ts\(2,\d+\): error TS2322/);
    writeFileSync(core, original);
  }
});
