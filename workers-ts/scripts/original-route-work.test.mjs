import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPinnedOriginalCompiler } from './native-original-resolution-capture.mjs';
import { observeRoute, compareRouteModes } from './original-route-work.mjs';

test('source-range observations attribute real Hono overloads and prewarm imported returns before contextual checking', t => {
  const { ts } = loadPinnedOriginalCompiler();
  const dir = mkdtempSync(join(tmpdir(), 'original-route-work-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'controllers'));
  mkdirSync(join(dir, 'node_modules'));
  symlinkSync(fileURLToPath(new URL('../node_modules/hono', import.meta.url)), join(dir, 'node_modules/hono'), 'dir');
  writeFileSync(join(dir, 'controllers/handlers.ts'), `
    import type { Context } from 'hono';
    export const first = (c: Context) => c.json({ good: true });
    export function second(c: Context) { return c.json({ other: true }); }
  `);
  const routeFile = join(dir, 'routes.ts');
  const routeText = `import { Hono } from 'hono';
import * as Handlers from '@/controllers/handlers';
import { second as alias } from '@/controllers/handlers';
const api = new Hono();
api.get('/private-fixture-path', Handlers.first);
for (const p of ['/b']) api.post(p, alias);
api.get('/duplicate', Handlers.first);
api.get('/inline', c => Handlers.second(c));
api.get('/invalid', 42);
`;
  writeFileSync(routeFile, routeText);
  const reports = ['semantic', 'overloads', 'controllers-first'].map(mode => {
    const program = ts.createProgram([routeFile], { noEmit: true, strict: true, target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, skipLibCheck: true, types: [],
      baseUrl: dir, paths: { '@/*': ['./*'] } });
    const observation = observeRoute({ ts, program, routeFile, receiver: 'api', mode });
    return { schema: 'original-route-work/v1', target: 'fixture', commit: 'fixture', inputSha256: 'fixture',
      roots: 1, files: program.getSourceFiles().length, observation };
  });
  const summary = compareRouteModes(reports);
  assert.deepEqual(summary.map(s => s.calls), [5, 5, 5]);
  assert.deepEqual(summary.map(s => s.controllerRequests), [0, 0, 2]);
  assert.equal(summary[0].diagnostics, 1);
  assert.ok(summary[1].honoDeclarations >= 4);
  const { registrations, controllers, phases } = reports[2].observation;
  assert.deepEqual(registrations.map(c => c.directControllerArguments), [1, 1, 1, 0, 0]);
  assert.deepEqual(controllers.map(c => [c.callIndex, c.signatures]), [[0, 1], [1, 1]]);
  assert.ok(controllers.every(c => Number.isInteger(c.declarationSourceIndex)));
  assert.ok(phases.controllers.instantiations > 0);
  assert.ok(phases.overloads.instantiations > 0);
  assert.equal(phases.total.instantiations, phases.controllers.instantiations + phases.overloads.instantiations + phases.semantic.instantiations);
  assert.equal(routeText.slice(registrations[0].start, registrations[0].end), "api.get('/private-fixture-path', Handlers.first)");
  assert.ok(!JSON.stringify(reports).includes('private-fixture-path'));
  reports[1].observation.initial.instantiations++;
  assert.throws(() => compareRouteModes(reports), /differ/);
});
