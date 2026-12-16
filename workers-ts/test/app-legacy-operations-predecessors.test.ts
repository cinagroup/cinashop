import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { readCheckpointAcceptedAuthorView } from './helpers/migrationMergeSourceBinding';
import { projectAppObservedUnchangedDigest } from './helpers/appObservedUnchangedPredecessor';

const root = resolve(import.meta.dirname, '../..');
const original = JSON.parse(readFileSync(resolve(root, 'workers-ts/audit/wechat-app-author-source-binding-20261028.json'), 'utf8')) as {
  observed_unchanged: Record<string,string>;
};
const proof = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-legacy-operations-predecessors-20261211.json'), 'utf8')) as {
  members: { file: string; index: number; chunkStart: number }[];
};

const supplier = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-supplier-order-video-predecessors-20261212.json'), 'utf8')) as {
  members: { file: string; index: number; chunkStart: number; predecessor: { sha256: string };
    inverseEdits: { offset: number; afterBytes: number; beforeUtf8: string }[] }[];
};

const permissions = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-supplier-permission-predecessor-20261212.json'), 'utf8')) as typeof supplier;
const configSave = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/app-supplier-config-save-predecessor-20261212.json'), 'utf8')) as typeof supplier;
const supplierFiles = [...supplier.members, ...configSave.members];
const directParents = ['supplier-settings', 'erp-provider-facts'].flatMap(slug => {
  const fixture = readFileSync(resolve(import.meta.dirname, `fixtures/app-${slug}-predecessor-20261212.json`), 'utf8');
  return (JSON.parse(fixture) as typeof supplier).members;
});

it.each([...proof.members, ...supplierFiles, ...directParents])('recovers the exact signed App inventory member $file and rejects altered live images', ({ file, index, chunkStart }) => {
  const path = resolve(root, file), native = readFileSync(path), checkpoint = readCheckpointAcceptedAuthorView(path);
  const [name, expected] = Object.entries(original.observed_unchanged)[index]!;
  expect(name).toBe(file);
  expect(createHash('sha256').update(native).digest('hex')).not.toBe(expected);
  const project = (data: Uint8Array, accepted: Uint8Array, start = chunkStart, catalog = original) =>
    projectAppObservedUnchangedDigest(file, start, data, accepted, catalog);
  expect(project(native, checkpoint)).toBe(expected);
  if (index === 3392) {
    expect(createHash('sha256').update(checkpoint).digest('hex')).toBe('99d39273f759e43b63146aaffc4c74ea8b425821a9196ea0d6a1b9bb69e1ca25');
    expect(() => project(native, native)).toThrow('native and checkpoint images differ');
  }
  if (file === 'workers-ts/src/routes/supplierapi.ts') {
    const { projectSupplierTemplatesRoutePredecessor, projectSupplierCopyrightRoutePredecessor, projectSupplierSheetInfoRoutePredecessor } = createRequire(import.meta.url)('./helpers/supplierOwnedMetadataRoutePredecessor.cjs') as {
      projectSupplierTemplatesRoutePredecessor(file: string, source: string): string;
      projectSupplierCopyrightRoutePredecessor(file: string, source: string): string;
      projectSupplierSheetInfoRoutePredecessor(file: string, source: string): string;
    };
    const { projectSupplierMainRoute } = createRequire(import.meta.url)('./helpers/supplierOwnedMetadataRoutePredecessor.cjs');
    const main = projectSupplierMainRoute(file, new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(native));
    expect(() => project(Buffer.from(main), checkpoint)).toThrow('complete current source differs');
    const copyright = projectSupplierTemplatesRoutePredecessor(file, main);
    expect(() => project(Buffer.from(copyright), checkpoint)).toThrow('complete current source differs');
    const sheet = projectSupplierCopyrightRoutePredecessor(file, copyright);
    expect(() => project(Buffer.from(sheet), checkpoint)).toThrow('complete current source differs');
    const invoice = Buffer.from(projectSupplierSheetInfoRoutePredecessor(file, sheet));
    expect(createHash('sha256').update(invoice).digest('hex')).toBe('31944cde5c2bcd1e3da94e26292b7ba37b69fcf6f019f6c363cbe73403693954');
    expect(() => project(invoice, checkpoint)).toThrow('complete current source differs');
    expect(() => project(native, invoice)).toThrow('native and checkpoint images differ');
    expect(createHash('sha256').update(checkpoint).digest('hex'))
      .toBe('a4c8b281507572139752a61223b5f5c907e8801463896181a73dac8daff16944');
    expect(() => project(native, native)).toThrow('native and checkpoint images differ');
  }
  const altered = Buffer.from(native);
  altered[Math.floor(native.length / 2)] ^= 1;
  for (const corrupt of [altered, native.subarray(1), Buffer.concat([native, Buffer.from('\n')])]) {
    expect(() => project(corrupt, corrupt)).toThrow('complete current source differs');
  }
  expect(() => project(native, altered)).toThrow('native and checkpoint images differ');
  expect(() => project(native, checkpoint, chunkStart + 32)).toThrow('file not in exact chunk scope');
  expect(() => project(native, checkpoint, chunkStart, {
    observed_unchanged: { ...original.observed_unchanged, [file]: '0'.repeat(64) },
  })).toThrow('original proof inventory differs');
});

it.each([...supplierFiles, ...directParents])('rejects the already projected parent as either image for $file', row => {
  const path = resolve(root, row.file), native = readFileSync(path), checkpoint = readCheckpointAcceptedAuthorView(path);
  expect(Buffer.from(checkpoint).equals(native)).toBe(true);
  let parent: Buffer = native;
  if (row.file === permissions.members[0].file) {
    const { projectD336Integration } = createRequire(import.meta.url)('./helpers/adminProductShippingTemplateHistoricalInput.cjs');
    parent = Buffer.from(projectD336Integration(row.file, new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(native)));
    expect(createHash('sha256').update(parent).digest('hex')).toBe('7d6339aaa74b5317782bb509ef7faad6796c5fa111cecc10c5886b91f7ec6b45');
  }
  for (const { offset, afterBytes, beforeUtf8 } of [...row.inverseEdits].reverse())
    parent = Buffer.concat([parent.subarray(0, offset), Buffer.from(beforeUtf8), parent.subarray(offset + afterBytes)]);
  expect(createHash('sha256').update(parent).digest('hex')).toBe(row.predecessor.sha256);
  const project = (source: Buffer, accepted: Buffer) =>
    projectAppObservedUnchangedDigest(row.file, row.chunkStart, source, accepted, original);
  expect(() => project(parent, parent)).toThrow('complete current source differs');
  expect(() => project(native, parent)).toThrow('native and checkpoint images differ');
  expect(() => project(parent, native)).toThrow('native and checkpoint images differ');
  if (row.file === permissions.members[0].file) {
    const prior = permissions.members[0];
    for (const { offset, afterBytes, beforeUtf8 } of [...prior.inverseEdits].reverse())
      parent = Buffer.concat([parent.subarray(0, offset), Buffer.from(beforeUtf8), parent.subarray(offset + afterBytes)]);
    expect(createHash('sha256').update(parent).digest('hex')).toBe(prior.predecessor.sha256);
    expect(() => project(parent, parent)).toThrow('complete current source differs');
    expect(() => project(native, parent)).toThrow('native and checkpoint images differ');
  }
});

it('restores the accepted withdrawal source through the migration merge checkpoint', () => {
  const path = resolve(root, 'workers-ts/src/services/user/UserWithdrawalService.ts');
  expect(createHash('sha256').update(readCheckpointAcceptedAuthorView(path)).digest('hex'))
    .toBe('727f749ca2dc7467149d92f61d27c99a9b9007b9eace334a60fd87b3bcf75f07');
});
