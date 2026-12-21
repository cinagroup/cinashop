import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { projectDeclarationInput, projectMembershipInput, projectProviderReaderWiring } from './helpers/providerHistoricalInputs';
import { readCheckpointAcceptedAuthorView } from './helpers/migrationMergeSourceBinding';

const root = resolve(import.meta.dirname, '../..');
const files = [
  'activity/CouponScopeDescriptionService', 'admin/AdminConfigClassService', 'out/OutProductDetailProjection',
  'product/ProductMetadataService', 'product/VirtualProductInventoryService', 'system/SystemMetadataService',
].map(name => 'workers-ts/src/services/' + name + '.ts');
const proof = JSON.parse(readFileSync(resolve(root, 'workers-ts/test/fixtures/declaration-types-source-binding-20261202.json'), 'utf8')) as {
  predecessorCommit: string; sources: { file: string; predecessor: { gitBlobSha1: string } }[];
};
const emit = (source: string) => ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: true },
}).outputText;

describe('declaration type names preserve historical evidence and executable code', () => {
  it('pins the six changed files to the release predecessor', () => {
    expect(proof.sources.map(row => row.file)).toEqual(files);
    expect(proof.predecessorCommit).toBe('b962477763264e9517737c15f4320170091cbd51');
  });
  it.each(files)('reconstructs the entire pre-export Git blob for %s', file => {
    const current = readFileSync(resolve(root, file), 'utf8');
    const previous = projectMembershipInput(file, current);
    const declared = projectDeclarationInput(file, current);
    if (file.endsWith('/VirtualProductInventoryService.ts')) {
      expect(current).toBe(declared.replace('        unique: storeProductAttrValue.unique,\n',
        '        // The SKU column is CHAR(8). Card rows and import requests use the unpadded key.\n' +
        '        unique: sql<string>`rtrim(${storeProductAttrValue.unique})`,\n'));
      expect(() => projectMembershipInput(file, declared)).toThrow('complete current source differs');
    }
    const expected = proof.sources.find(row => row.file === file)!.predecessor.gitBlobSha1;
    expect(createHash('sha1').update(`blob ${Buffer.byteLength(previous)}\0`).update(previous).digest('hex')).toBe(expected);
    expect(readCheckpointAcceptedAuthorView(resolve(root, file), 'utf8')).toBe(previous);
    expect(emit(declared)).toBe(emit(previous));
    for (const changed of [previous, current + '\n', 'X' + current.slice(1)]) {
      expect(() => projectMembershipInput(file, changed)).toThrow('complete current source differs');
    }
  });
});

describe('privilege catalog type arguments preserve the historical audit sources', () => {
  const migrations = 'workers-ts/src/migrations/';
  it.each([
    { file: migrations + 'auditManagerRuntimePrivileges.ts', sites: 1, project: projectMembershipInput,
      sha256: '26ae53390f566278e4d48fb62bca2ea06a87d3fb0c708b869bc80bf73c207d38' },
    { file: migrations + 'auditCustomerFinancialRuntimePrivileges.ts', sites: 2, project: projectProviderReaderWiring,
      sha256: '99f0d37631ccaeefe4a47f086301429870cfca050dfaadae0f03e2cfd91ed5f5' },
  ])('reconstructs the guarded reflection predecessor of $file', ({ file, sites, project, sha256 }) => {
    const current = readFileSync(resolve(root, file), 'utf8');
    const before = project(file, current);
    expect(createHash('sha256').update(before).digest('hex')).toBe(sha256);
    expect(before.split('Object.values(models)')).toHaveLength(sites + 1);
    expect(current).toBe(before.replaceAll('Object.values(models)', 'Object.values<unknown>(models)'));
    expect(emit(current)).toBe(emit(before));
    for (const invalid of [before, current + '\n', 'X' + current.slice(1)]) {
      expect(() => project(file, invalid)).toThrow('complete current source differs');
    }
  });
});

it('preserves the guarded table inventory source read by historical author audits', () => {
  const file = 'workers-ts/scripts/audit-runtime-table-access.ts';
  const current = readFileSync(resolve(root, file), 'utf8');
  const before = readCheckpointAcceptedAuthorView(resolve(root, file), 'utf8');
  expect(createHash('sha256').update(before).digest('hex')).toBe('05f5108ed277490d222ce0e61387f864f6f61236cb46a221cb9f1e7ff89a350f');
  expect(current).toBe(before.replace('Object.entries(schema)', 'Object.entries<unknown>(schema)'));
  expect(emit(current)).toBe(emit(before));
  for (const invalid of [before, current + '\n', 'X' + current.slice(1)]) {
    expect(() => projectMembershipInput(file, invalid)).toThrow('complete current source differs');
  }
});

it('preserves the five optional integral batch locks and the complete historical DAO source', () => {
  const file = 'workers-ts/src/services/admin/AdminIntegralBatchData.ts';
  const current = readFileSync(resolve(root, file), 'utf8');
  const before = readCheckpointAcceptedAuthorView(resolve(root, file), 'utf8');
  expect(createHash('sha256').update(before).digest('hex')).toBe('2b8ba2f1669286200de03996446fb84da99673a8257b56ee13eda9d73b39b6a3');
  expect(current.match(/ as QueryThenable<typeof (query|sourceQuery|skuQuery)>/g)).toHaveLength(5);
  expect(emit(current)).toBe(emit(before));
  for (const invalid of [before, current + '\n', current.replace("for('share'", "for('update'")]) {
    expect(() => projectMembershipInput(file, invalid)).toThrow('complete current source differs');
  }
});
