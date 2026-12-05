import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectSeckillVisibilityPredecessor } from './helpers/seckillVisibilitySourceBinding';
import { readMembershipContinuityHistoricalFile, readRechargeRefundPredecessorFile, readRechargeNoticePredecessorFile } from './helpers/rechargeRefundSourceContinuity';

const root = resolve(import.meta.dirname, '../..');
const sha = (source: string) => createHash('sha256').update(source).digest('hex');
// Independently recorded actual Git images at 416921f4; neither expected
// values nor file inventory are supplied by the new projection fixture.
const images = [
  ['workers-ts/src/services/activity/ActivityService.ts', '17e608e4692bdd991df9466d79a8a43d7b9395eebd3ea09c956f790f235d3a7b'],
  ['workers-ts/src/controllers/api/v1/UserActivityController.ts', 'd8e4cc80d38a3ff6cf52ba81e15d24a0c0113a84a5b9a52bd030d180985349bd'],
  ['workers-ts/src/services/activity/SeckillSkuCatalogService.ts', 'aea42a3aaff82c85805ab2b0644b0f547a3a4c009cdfab39a4c3839e759ab2e8'],
  ['workers-ts/test/seckill-sku-catalog-postgres.test.ts', 'd8b3966fc5c8455498f3879839c2dd6a4902caf01b471d6f0aa972bc5dd33aa5'],
  ['workers-ts/test/public-product-estimate-source-continuity.test.ts', 'b7c14afe57fd7f373e8164ed8c94cc7e03dc4aebda8647135db85c35dd8019db'],
  ['workers-ts/test/bargain-detail-source-binding.test.ts', 'df9bca457c65c2381310b456c63b936a7560bcc611a47da8ec98985a1fd8b4cd'],
  ['view/uniapp-ts/scripts/terser-ws-source-continuity.test.cjs', 'e730c45a3b54ded643da5c54d8c99d886b9523ba04335e2129ea59387a78c34b'],
];
describe('seckill eligibility source views', () => {
  it.each(images)('restores only the exact full current image: %s', (file, expected) => {
    const current = readFileSync(resolve(root, file), 'utf8');
    const previous = projectSeckillVisibilityPredecessor(file, current);
    expect(sha(previous)).toBe(expected);
    expect(() => projectSeckillVisibilityPredecessor(file, current + '\n')).toThrow(/current source differs/);
    expect(() => projectSeckillVisibilityPredecessor(file, previous)).toThrow(/current source differs/);
  });
  it('selects the added SKU source only for the older membership view', () => {
    const file = 'workers-ts/src/services/activity/SeckillSkuCatalogService.ts';
    const path = resolve(root, file), current = readFileSync(path, 'utf8');
    expect(sha(readMembershipContinuityHistoricalFile(path, 'utf8'))).toBe(images[2][1]);
    expect(readRechargeRefundPredecessorFile(path, 'utf8')).toBe(current);
    expect(readRechargeNoticePredecessorFile(path, 'utf8')).toBe(current);
    expect(projectSeckillVisibilityPredecessor('unrelated.ts', 'unchanged')).toBe('unchanged');
  });
});
