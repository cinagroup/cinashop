import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { projectAdminAuthorInput } from './helpers/providerHistoricalInputs';
import { readDeliveryPredecessor, readStaffPredecessor, readPlatformMenuPredecessor } from './helpers/wechatAppAuthorSourceBinding';

const file = 'workers-ts/src/services/system/AttachmentService.ts';
const physical = resolve(import.meta.dirname, '../..', file);
const native = readFileSync(physical, 'utf8');
const digest = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');

it('restores the same exact attachment bytes for the Staff, Store and Profile authors', () => {
  const predecessor = projectAdminAuthorInput(file, native);
  expect(digest(predecessor)).toBe('242ba0d529c6edcd6e753d452c30ddef116937f26441303a1c3f41617efd681e');
  for (const [name, reader] of [
    ['staff-author-source-binding-20261026', readDeliveryPredecessor],
    ['store-author-source-binding-20261026', readStaffPredecessor],
    ['admin-profile-source-binding-20261025', readPlatformMenuPredecessor],
  ] as const) {
    const proof = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit', name + '.json'), 'utf8'));
    expect(proof.observed_unchanged[file]).toBe(digest(predecessor));
    expect(reader(physical, 'utf8')).toBe(predecessor);
    expect(digest(reader(physical))).toBe(digest(predecessor));
  }
  for (const invalid of [native.slice(1), native + '\n', predecessor, native.replace('await policy?.session()', 'void policy')])
    expect(() => projectAdminAuthorInput(file, invalid)).toThrow('complete current source differs');
});
