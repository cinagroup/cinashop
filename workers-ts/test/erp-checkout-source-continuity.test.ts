import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { readCheckpointAcceptedAuthorView } from './helpers/migrationMergeSourceBinding';
import { reverseAdminStoreCheckpointSource } from './helpers/adminStoreCheckpointSourceBinding';

// Check the checkout file independently of other members of App chunk 3488.
// Keep the original chunk and its complete source inventory intact.
it('retains the checkout checkpoint and exact earlier App image after freezing ERP codes', () => {
  const file = 'workers-ts/src/services/order/StoreOrderCreateService.ts';
  const checkpoint = readCheckpointAcceptedAuthorView(resolve(import.meta.dirname, '../..', file), 'utf8');
  const digest = (source: string) => createHash('sha256').update(source).digest('hex');
  expect(digest(checkpoint)).toBe('18cefa944abe4781d804d071222ea5800652b92033e885fe846902d5e0e70589');
  const earlier = reverseAdminStoreCheckpointSource(file, checkpoint);
  expect(digest(earlier)).toBe('f16728a8b79cd2c1752721220d9d348f4f460ccf85098caefa829c4b472e32d3');
  for (const drift of [earlier, checkpoint + '\n', checkpoint.slice(1)]) {
    expect(() => reverseAdminStoreCheckpointSource(file, drift)).toThrow();
  }
});
