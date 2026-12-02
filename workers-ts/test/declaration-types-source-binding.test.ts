import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { projectMembershipInput } from './helpers/providerHistoricalInputs';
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
    const expected = proof.sources.find(row => row.file === file)!.predecessor.gitBlobSha1;
    expect(createHash('sha1').update(`blob ${Buffer.byteLength(previous)}\0`).update(previous).digest('hex')).toBe(expected);
    expect(readCheckpointAcceptedAuthorView(resolve(root, file), 'utf8')).toBe(previous);
    expect(emit(current)).toBe(emit(previous));
    for (const changed of [previous, current + '\n', 'X' + current.slice(1)]) {
      expect(() => projectMembershipInput(file, changed)).toThrow('complete current source differs');
    }
  });
});
