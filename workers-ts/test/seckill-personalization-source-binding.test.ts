import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
type Projection = (file: string, source: string) => string;
const { projectSeckillDefaultPersonalDataPredecessor }: { projectSeckillDefaultPersonalDataPredecessor: Projection } = require('./helpers/seckillDefaultPersonalDataSourceBinding.cjs');
const { projectSeckillPersonalizationPredecessor }: { projectSeckillPersonalizationPredecessor: Projection } = require('./helpers/seckillPersonalizationSourceBinding.cjs');
const { projectSeckillVisibilityPredecessor }: { projectSeckillVisibilityPredecessor: Projection } = require('./helpers/seckillVisibilitySourceBinding.cjs');

const root = resolve(import.meta.dirname, '../..');
const file = 'workers-ts/src/services/activity/ActivityService.ts';
const physical = readFileSync(resolve(root, file), 'utf8');
const current = projectSeckillDefaultPersonalDataPredecessor(file, physical);
const sha = (source: string | Buffer) => createHash('sha256').update(source).digest('hex');
// Independently read from Git 2455b6ecf3ace23beedf38f51c89fc2fe0f0e11c:
// blob 6d04bcfdc796be3f86edcb77711181d144d99dbd. These expected values
// do not come from the new projection fixture or from its returned image.
const previousBytes = 46_214;
const previousSha = 'c5ce02f1a50085b9dd653db7d20dc090d90d400eb65ff6acc8b6257a6c61aa3d';
const at416Sha = '17e608e4692bdd991df9466d79a8a43d7b9395eebd3ea09c956f790f235d3a7b';

describe('exact seckill personalization historical source layer', () => {
  it('restores the entire current ActivityService to the independently recorded Git 2455 image', () => {
    expect(Buffer.byteLength(current)).toBe(46_216);
    expect(sha(current)).toBe('36c0430fd80f00bac538c00ad22db60578e3789ef1620b7f04f76717473b163a');
    const previous = projectSeckillPersonalizationPredecessor(file, current);
    expect(Buffer.byteLength(previous)).toBe(previousBytes);
    expect(sha(previous)).toBe(previousSha);
    const header = Buffer.from(`blob ${Buffer.byteLength(previous)}\0`);
    expect(createHash('sha1').update(header).update(previous).digest('hex')).toBe('6d04bcfdc796be3f86edcb77711181d144d99dbd');
    expect(previous).toBe(current.replace('readActivityDetailDesign(this.container.db,item,1,uid)',
      'readActivityDetailDesign(this.container.db,item,1,0)'));
  });

  it('rejects the predecessor, older image, corruption, missing edit and duplicate content', () => {
    const previous = projectSeckillPersonalizationPredecessor(file, current);
    const older = projectSeckillVisibilityPredecessor(file, physical);
    const line = current.split('\n').find(value => value.includes('readActivityDetailDesign(this.container.db,item,1,uid)'))!;
    for (const changed of [previous, older, current + '\n', current.replace('export class ActivityService', 'export class AlteredService'),
      current.replace(line + '\n', ''), current.replace(line, line + '\n' + line)])
      expect(() => projectSeckillPersonalizationPredecessor(file, changed)).toThrow(/current source differs/);
    expect(() => projectSeckillVisibilityPredecessor(file, previous)).toThrow(/current source differs/);
  });

  it('composes through the unchanged visibility proof to its independently recorded Git 416 image', () => {
    const previous = projectSeckillVisibilityPredecessor(file, physical);
    expect(Buffer.byteLength(previous)).toBe(45_218);
    expect(sha(previous)).toBe(at416Sha);
    const oldProof = readFileSync(resolve(root, 'workers-ts/test/fixtures/seckill-visibility-source-binding-20261201.json'));
    expect(sha(oldProof)).toBe('3dcac38bdf00642c1d1f59ef9700501a9cb0b7c1e9dc46ab1dc26af0b85a92cd');
    // Buffer's default decoding is UTF-8; no explicit encoding is needed
    // for this JSON fixture.
    expect(JSON.parse(oldProof.toString()).sources).toHaveLength(7);
  });

  it.each([
    'workers-ts/src/controllers/api/v1/UserActivityController.ts',
    'workers-ts/src/services/activity/SeckillSkuCatalogService.ts',
    'workers-ts/test/seckill-sku-catalog-postgres.test.ts',
    'workers-ts/test/public-product-estimate-source-continuity.test.ts',
    'workers-ts/test/bargain-detail-source-binding.test.ts',
    'view/uniapp-ts/scripts/terser-ws-source-continuity.test.cjs',
    'unrelated.ts',
  ])('passes unrelated source through without adding it to the one-file proof: %s', other => {
    expect(projectSeckillPersonalizationPredecessor(other, 'untouched bytes\n')).toBe('untouched bytes\n');
  });
});
