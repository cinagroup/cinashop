import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
type Projection = (file: string, source: string) => string;
const { projectSeckillDefaultPersonalDataPredecessor }: { projectSeckillDefaultPersonalDataPredecessor: Projection } = require('./helpers/seckillDefaultPersonalDataSourceBinding.cjs');
const { projectSeckillControllerEnvironmentPredecessor }: { projectSeckillControllerEnvironmentPredecessor: Projection } = require('./helpers/seckillControllerEnvironmentSourceBinding.cjs');
const { projectSeckillVisibilityPredecessor }: { projectSeckillVisibilityPredecessor: Projection } = require('./helpers/seckillVisibilitySourceBinding.cjs');
const root = resolve(import.meta.dirname, '../..');
const file = 'workers-ts/src/controllers/api/v1/UserActivityController.ts';
const physical = readFileSync(resolve(root, file), 'utf8');
const current = projectSeckillDefaultPersonalDataPredecessor(file, physical);
const sha = (source: string | Buffer) => createHash('sha256').update(source).digest('hex');
// Independent Git read at e38f502702f14edd7ba470254f41c6c0613c7253:
// blob cfa79ccd6fd1a64fee83983420e4c658cb840601. Neither the expected
// image hashes below nor the inventory are loaded from the new fixture.
const predecessorSha = 'fd5e82976da0c1f3337e076d9a1b5505d1c77edc7f66c65650b32a68110dcbfe';
const at416Sha = 'd8e4cc80d38a3ff6cf52ba81e15d24a0c0113a84a5b9a52bd030d180985349bd';
const currentPair = '  const svc = new ActivityService(c.get("container"), c.env);\n'
  + '  return jsonOk(c, await svc.seckillDetail(Number(c.req.param("id")), new Date(), c.get("uid") ?? 0));\n';
const previousPair = currentPair.replace('new ActivityService(c.get("container"), c.env)', 'new ActivityService(c.get("container"))');

describe('exact default seckill controller environment historical layer', () => {
  it('restores the complete working Controller to the independent Git e38 image', () => {
    expect(Buffer.byteLength(current)).toBe(23_489);
    expect(sha(current)).toBe('a7d2a78e04e70585bafef5e67cb7cb162f97726c1bfe7c2cd6e36180de4cbf9c');
    expect(current.split(currentPair)).toHaveLength(2);
    const previous = projectSeckillControllerEnvironmentPredecessor(file, current);
    expect(previous).toBe(current.replace(currentPair, previousPair));
    expect(Buffer.byteLength(previous)).toBe(23_482);
    expect(sha(previous)).toBe(predecessorSha);
    expect(createHash('sha1').update(Buffer.from(`blob ${Buffer.byteLength(previous)}\0`)).update(previous).digest('hex'))
      .toBe('cfa79ccd6fd1a64fee83983420e4c658cb840601');
  });

  it('refuses predecessor and older images, tampering, a gap or a duplicate', () => {
    const previous = projectSeckillControllerEnvironmentPredecessor(file, current);
    const older = projectSeckillVisibilityPredecessor(file, physical);
    for (const changed of [previous, older, current + '\n', current.replace('const MAX_COMPAT_BODY_BYTES', 'const ALTERED_BODY_BYTES'),
      current.replace(currentPair, ''), current.replace(currentPair, currentPair + currentPair)])
      expect(() => projectSeckillControllerEnvironmentPredecessor(file, changed)).toThrow(/current source differs/);
    expect(() => projectSeckillVisibilityPredecessor(file, previous)).toThrow(/current source differs/);
  });

  it('composes before the unchanged personalization and seven-file visibility proofs to Git 416', () => {
    const previous = projectSeckillVisibilityPredecessor(file, physical);
    expect(Buffer.byteLength(previous)).toBe(23_453);
    expect(sha(previous)).toBe(at416Sha);
    const oldProof = readFileSync(resolve(root, 'workers-ts/test/fixtures/seckill-visibility-source-binding-20261201.json'));
    expect(sha(oldProof)).toBe('3dcac38bdf00642c1d1f59ef9700501a9cb0b7c1e9dc46ab1dc26af0b85a92cd');
    expect(JSON.parse(oldProof.toString()).sources).toHaveLength(7);
    expect(sha(readFileSync(resolve(root, 'workers-ts/test/fixtures/seckill-personalization-source-binding-20261202.json'))))
      .toBe('1600692bd469226c360a624fb73b01ba2e2a6046dac39fb0afb3a8367d1137b7');
  });

  it.each([
    'workers-ts/src/services/activity/ActivityService.ts',
    'workers-ts/src/services/activity/SeckillSkuCatalogService.ts',
    'workers-ts/test/seckill-sku-catalog-postgres.test.ts',
    'workers-ts/test/public-product-estimate-source-continuity.test.ts',
    'workers-ts/test/bargain-detail-source-binding.test.ts',
    'view/uniapp-ts/scripts/terser-ws-source-continuity.test.cjs',
    'unrelated.ts',
  ])('passes other files through without widening the Controller-only proof: %s', other => {
    expect(projectSeckillControllerEnvironmentPredecessor(other, 'unchanged source\n')).toBe('unchanged source\n');
  });
});
