import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

type Image = { bytes: number; sha256: string; gitBlobSha1: string };
type Projection = (file: string, source: string) => string;
const require = createRequire(import.meta.url);
const { projectSupplierOwnedMetadataRoutePredecessor }: { projectSupplierOwnedMetadataRoutePredecessor: Projection } =
  require('./helpers/supplierOwnedMetadataRoutePredecessor.cjs');
const { isSupplierHonoEnvSource, projectSupplierHonoEnvPredecessor }: {
  isSupplierHonoEnvSource(file: string): boolean;
  projectSupplierHonoEnvPredecessor: Projection;
} = require('./helpers/supplierHonoEnvSourceBinding.cjs');
const { isSeckillVisibilitySource, projectSeckillVisibilityPredecessor }: {
  isSeckillVisibilitySource(file: string): boolean;
  projectSeckillVisibilityPredecessor: Projection;
} = require('./helpers/seckillVisibilitySourceBinding.cjs');
const root = resolve(import.meta.dirname, '../..');
const sha = (source: string | Uint8Array) => createHash('sha256').update(source).digest('hex');
const identity = (source: string): Image => ({
  bytes: Buffer.byteLength(source), sha256: sha(source),
  gitBlobSha1: createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex'),
});
const proofBytes = readFileSync(resolve(import.meta.dirname, 'fixtures/supplier-hono-env-source-binding-20261202.json'));
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(proofBytes)) as {
  version: 1; predecessorCommit: string;
  sources: { file: string; current: Image; predecessor: Image }[];
  newSource: { file: string } & Image;
};
const read = (file: string) => readFileSync(resolve(root, file), 'utf8');
const options: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, isolatedModules: true,
};

describe('exact Supplier shared Hono type-only source increment', () => {
  it('pins the complete 27 predecessor images and the one new type-only source', () => {
    expect(sha(proofBytes)).toBe('be8d17e844e05afbd3a7044c4dc866cfcf9c393fab8a83772e0c56f074c3bbe9');
    expect(proof.predecessorCommit).toBe('283d1bb18902c17c9ad430eadcf7247dd3e356cc');
    expect(proof.sources).toHaveLength(27);
    expect(new Set(proof.sources.map(row => row.file)).size).toBe(27);
    const { file, ...image } = proof.newSource;
    const shared = read(file);
    expect(identity(shared)).toEqual(image);
    // Both old member names and their exact imported types are retained.
    expect(shared).toContain("import type { AppVariables, Env } from '@/env';");
    expect(shared).toContain('export type AppHonoEnv = {\n  Bindings: Env;\n  Variables: AppVariables;\n};');
    const output = ts.transpileModule(shared, { fileName: file, compilerOptions: options, reportDiagnostics: true });
    expect(output.diagnostics).toEqual([]);
    expect(output.outputText.trim()).toBe('export {};');
    expect(isSupplierHonoEnvSource(file)).toBe(false); // genuinely new; no invented predecessor
  });

  for (const row of proof.sources) {
    it(`reverses only matching full source and retains byte-identical isolated JS: ${row.file}`, () => {
      const physical = read(row.file);
      const current = projectSupplierOwnedMetadataRoutePredecessor(row.file, physical);
      expect(identity(current)).toEqual(row.current);
      expect(isSupplierHonoEnvSource(row.file)).toBe(true);
      expect(isSeckillVisibilitySource(row.file)).toBe(true);
      const before = projectSupplierHonoEnvPredecessor(row.file, physical);
      expect(identity(before)).toEqual(row.predecessor);
      expect(projectSeckillVisibilityPredecessor(row.file, physical)).toBe(before);
      expect(current).toContain('import type { AppHonoEnv } from ');
      expect(current.split('\n')).toHaveLength(before.split('\n').length);
      for (const invalid of [physical + '\n', physical.slice(1), before])
        expect(() => projectSupplierHonoEnvPredecessor(row.file, invalid)).toThrow('complete current source differs');
      // No transitive module resolution occurs in this check. It independently
      // compares the erased runtime source; the original full TS gate is retained.
      const afterJS = ts.transpileModule(current, { fileName: row.file, compilerOptions: options, reportDiagnostics: true });
      const beforeJS = ts.transpileModule(before, { fileName: row.file, compilerOptions: options, reportDiagnostics: true });
      expect(afterJS.diagnostics).toEqual([]);
      expect(beforeJS.diagnostics).toEqual([]);
      expect(afterJS.outputText).toBe(beforeJS.outputText);
    });
  }

  it('does not broaden the historical selector or project arbitrary source', () => {
    const unrelated = 'workers-ts/src/controllers/admin/Unrelated.ts';
    expect(isSupplierHonoEnvSource(unrelated)).toBe(false);
    expect(isSeckillVisibilitySource(unrelated)).toBe(false);
    expect(projectSupplierHonoEnvPredecessor(unrelated, 'unrelated')).toBe('unrelated');
    expect(projectSeckillVisibilityPredecessor(unrelated, 'unrelated')).toBe('unrelated');
  });

  it('admits exactly the projected Supplier paths through the existing membership historical readport', async () => {
    const { readMembershipContinuityHistoricalFile, readRechargeRefundPredecessorFile,
      readRechargeNoticePredecessorFile } = await import('./helpers/rechargeRefundSourceContinuity');
    for (const row of proof.sources) {
      const path = resolve(root, row.file), current = read(row.file);
      const before = projectSupplierHonoEnvPredecessor(row.file, current);
      expect(readMembershipContinuityHistoricalFile(path, 'utf8')).toBe(before);
      expect(readMembershipContinuityHistoricalFile(path)).toEqual(Buffer.from(before));
      expect(readRechargeRefundPredecessorFile(path, 'utf8')).toBe(current);
      expect(readRechargeNoticePredecessorFile(path, 'utf8')).toBe(current);
    }
  });
});
