import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
type Projection = (file: string, source: string) => string;
const { projectIntegralListMetadataPredecessor, projectBargainListMetadataPredecessor, projectCombinationListMetadataPredecessor, projectSeckillListMetadataPredecessor, projectSeckillReplyStatsPredecessor, projectSeckillAttributePredecessor, projectSeckillDisplaySchedulePredecessor, projectSeckillDetailProductPredecessor, projectSeckillDefaultPersonalDataPredecessor }: {
  projectIntegralListMetadataPredecessor: Projection; projectBargainListMetadataPredecessor: Projection; projectCombinationListMetadataPredecessor: Projection; projectSeckillListMetadataPredecessor: Projection; projectSeckillReplyStatsPredecessor: Projection; projectSeckillAttributePredecessor: Projection; projectSeckillDisplaySchedulePredecessor: Projection; projectSeckillDetailProductPredecessor: Projection; projectSeckillDefaultPersonalDataPredecessor: Projection;
} = require('./helpers/seckillDefaultPersonalDataSourceBinding.cjs');
const { projectSeckillVisibilityPredecessor }: { projectSeckillVisibilityPredecessor: Projection } = require('./helpers/seckillVisibilitySourceBinding.cjs');
const root = resolve(import.meta.dirname, '../..');
const sha = (source: string | Buffer) => createHash('sha256').update(source).digest('hex');
const blob = (source: string) => createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');

// Full image sizes, SHA256 and Git blob identities independently recorded
// from the physical files and Git commits 848de551 and 416921f4. They are
// not taken from the projection proof or the helper's returned contents.
const images = [
  {
    file: 'workers-ts/src/services/activity/ActivityService.ts',
    current: [46_723, 'f75635a2833aaed186ad707419d026bfc87d7b9bb0f9e4d51b1a4534a3a1faeb', '9de7d0031b945c42820f99f76d8a94ce823aac4c'],
    git848: [46_216, '36c0430fd80f00bac538c00ad22db60578e3789ef1620b7f04f76717473b163a', 'daa86e0fe5ec09bdfa5b7ff7e05ce1980ccf2cb3'],
    git416: [45_218, '17e608e4692bdd991df9466d79a8a43d7b9395eebd3ea09c956f790f235d3a7b', 'ac27f249c7ec65e1468743e1571aff2893b8b389'],
    editedLine: "import { readSeckillDefaultCollection } from './SeckillDefaultCollection';\n",
  },
  {
    file: 'workers-ts/src/controllers/api/v1/UserActivityController.ts',
    current: [23_610, 'fc79e5a05b5b50d250fb9a6e13ba2e1cdec05717048aaa1793ca615780679a39', '8bcef19e4d39afab4431d82f77a40f033c424ecf'],
    git848: [23_489, 'a7d2a78e04e70585bafef5e67cb7cb162f97726c1bfe7c2cd6e36180de4cbf9c', '06c7ad39cb603712ef53ff78d922568c807e4ffb'],
    git416: [23_453, 'd8e4cc80d38a3ff6cf52ba81e15d24a0c0113a84a5b9a52bd030d180985349bd', 'bf1360c34aa9684cc375447d627cde00c2d60722'],
    editedLine: "import { jsonSeckillCurrentDetailSuccess } from '@/services/activity/SeckillDefaultDetailWire';\n",
  },
] as const;

describe('exact default seckill personal data historical layer', () => {
  it.each(images)('restores the entire $file image to independent Git 848de551 bytes', row => {
    const current = readFileSync(resolve(root, row.file), 'utf8');
    const accepted = projectSeckillDetailProductPredecessor(row.file, current);
    expect([Buffer.byteLength(accepted), sha(accepted), blob(accepted)]).toEqual(row.current);
    const previous = projectSeckillDefaultPersonalDataPredecessor(row.file, current);
    expect([Buffer.byteLength(previous), sha(previous), blob(previous)]).toEqual(row.git848);
  });

  it('binds the default-only reply statistics mode to the independent Git 07cae0de image', () => {
    const file=images[0].file, physical=readFileSync(resolve(root,file),'utf8');
    expect([Buffer.byteLength(physical),sha(physical),blob(physical)]).toEqual(
      [51373,'696d444e7dadaf0745a0cb1f6ebc38da69c4132b5bdb2fb8bb0dc4b3e820d12b','db2f35587c72b61b22d139e4fff441b6a31d961b']);
    const beforeIntegral=projectIntegralListMetadataPredecessor(file,physical);
    expect([Buffer.byteLength(beforeIntegral),sha(beforeIntegral),blob(beforeIntegral)]).toEqual(
      [50788,'4ed2e02f04a4481bbd35ca39c2281e2f4e6e727dab6499d38c5c3d4f21e07960','2d7bda0c87f154bfc105f5bf18377301ebe3688c']);
    for (const changed of [beforeIntegral, physical+'\n', physical.replace('const rows = await createContainerFromDb(tx).storeIntegralDao.list', 'const rows = await this.container.storeIntegralDao.list')])
      expect(()=>projectIntegralListMetadataPredecessor(file,changed)).toThrow(/current source differs/);
    const beforeBargain=projectBargainListMetadataPredecessor(file,physical);
    // Exact independent d92b307a blob, before the registered bargain list change.
    expect([Buffer.byteLength(beforeBargain),sha(beforeBargain),blob(beforeBargain)]).toEqual(
      [49424,'9b7f84f2ad81b620dbad830c98b6d9b5911a7af3f716ea0e5d9e6971dff48942','89e0195c64c2bce0617de055865611cbc4116993']);
    for (const changed of [beforeBargain, physical+'\n', physical.replace('brandNames.get(brandByProduct.get(item.productId)', 'brandNames.get(0')]) {
      expect(() => projectBargainListMetadataPredecessor(file,changed)).toThrow(/current source differs/);
    }
    expect(projectBargainListMetadataPredecessor('unrelated.ts','unchanged')).toBe('unchanged');
    const beforeCombination=projectCombinationListMetadataPredecessor(file,physical);
    expect([Buffer.byteLength(beforeCombination),sha(beforeCombination),blob(beforeCombination)]).toEqual(
      [48559,'66954d2018e95c930e7b8cea5f47ef3625ddf2e0c424f34b186255661c817c6c','ac5f09e4ab74afd118a6c3c13148dff2180a581a']);
    for (const changed of [beforeCombination, physical+'\n', physical.replace('product_price: Number(item.productPrice)', 'product_price: 0')]) {
      expect(() => projectCombinationListMetadataPredecessor(file,changed)).toThrow(/current source differs/);
    }
    const current=projectSeckillListMetadataPredecessor(file,physical);
    expect([Buffer.byteLength(current),sha(current),blob(current)]).toEqual(
      [47678,'9bb63058de283d80ba4d9725e925d86725a14af3c801881b52c6342a7788171e','af5e31d5b8742dcd99f99a831377dd079441d578']);
    for (const changed of [current, physical+'\n', physical.replace('readSeckillListMetadata(tx, rows)', '[]')]) {
      expect(() => projectSeckillListMetadataPredecessor(file,changed)).toThrow(/current source differs/);
    }
    const previous=projectSeckillReplyStatsPredecessor(file,physical);
    expect([Buffer.byteLength(previous),sha(previous),blob(previous)]).toEqual(
      [47660,'4eb5486ab76d5d0f69706c129283da96c4f7926487ff8aadf7739cea9bc67ebc','ba7f59d12901f8c8165e67684de6339eda82f855']);
    const edited="    const design = await readActivityDetailDesign(this.container.db,item,1,uid,'seckill-default');\n";
    expect(previous).toBe(current.replace(edited,"    const design = await readActivityDetailDesign(this.container.db,item,1,uid);\n"));
    for(const changed of [current,previous,physical+'\n',physical.replace(edited,''),physical.replace(edited,edited+edited)])
      expect(()=>projectSeckillReplyStatsPredecessor(file,changed)).toThrow(/current source differs/);
    expect(projectSeckillReplyStatsPredecessor('unrelated.ts','unchanged')).toBe('unchanged');
  });

  it('binds the stock and product-read changes to the previous complete ActivityService image', () => {
    const row = images[0];
    const current = readFileSync(resolve(root, row.file), 'utf8');
    const beforeAttributes = projectSeckillAttributePredecessor(row.file, current);
    expect([Buffer.byteLength(beforeAttributes), sha(beforeAttributes), blob(beforeAttributes)]).toEqual(
      [47481, 'a808952b8595ca14d0c2821efe39109a0315a15c619a846a1e43b8ba9a7ce437', '310e2ac816bc6cc9e1a9319eca2f9a31285ca155'],
    );
    expect(() => projectSeckillAttributePredecessor(row.file, beforeAttributes)).toThrow(/current source differs/);
    const beforeSchedule = projectSeckillDisplaySchedulePredecessor(row.file, current);
    expect([Buffer.byteLength(beforeSchedule), sha(beforeSchedule), blob(beforeSchedule)]).toEqual(
      [47204, '524d5a410287fb6978a6c55e47548fbfb069429836c982588746ba33a68d552a', 'e66803c3126d2c7788528dc392f27ba0427aafc2'],
    );
    const accepted = projectSeckillDetailProductPredecessor(row.file, current);
    for (const changed of [accepted, current + '\n', current.slice(1)]) {
      expect(() => projectSeckillDetailProductPredecessor(row.file, changed)).toThrow(/current source differs/);
    }
    expect(projectSeckillDetailProductPredecessor('./' + row.file, current)).toBe(current);
  });

  it.each(images)('refuses predecessor/older images and changed or duplicate source: $file', row => {
    const current = readFileSync(resolve(root, row.file), 'utf8');
    const previous = projectSeckillDefaultPersonalDataPredecessor(row.file, current);
    const older = projectSeckillVisibilityPredecessor(row.file, current);
    expect(current.split(row.editedLine)).toHaveLength(2);
    for (const changed of [previous, older, current + '\n', current.replace(row.editedLine, ''),
      current.replace(row.editedLine, row.editedLine + row.editedLine), current.replace(row.editedLine, row.editedLine.trimEnd() + ' // tampered\n')])
      expect(() => projectSeckillDefaultPersonalDataPredecessor(row.file, changed)).toThrow(/current source differs/);
    expect(() => projectSeckillVisibilityPredecessor(row.file, previous)).toThrow(/current source differs/);
  });

  it.each(images)('composes all exact successor layers to the full independent Git 416921f4 image: $file', row => {
    const physical = readFileSync(resolve(root, row.file), 'utf8');
    const previous = projectSeckillVisibilityPredecessor(row.file, physical);
    expect([Buffer.byteLength(previous), sha(previous), blob(previous)]).toEqual(row.git416);
  });

  it('preserves the three preceding immutable proof files and seven-source visibility inventory', () => {
    const proofDir = resolve(root, 'workers-ts/test/fixtures');
    const oldVisibility = readFileSync(resolve(proofDir, 'seckill-visibility-source-binding-20261201.json'), 'utf8');
    expect(sha(oldVisibility)).toBe('3dcac38bdf00642c1d1f59ef9700501a9cb0b7c1e9dc46ab1dc26af0b85a92cd');
    expect(JSON.parse(oldVisibility).sources).toHaveLength(7);
    expect(sha(readFileSync(resolve(proofDir, 'seckill-personalization-source-binding-20261202.json'))))
      .toBe('1600692bd469226c360a624fb73b01ba2e2a6046dac39fb0afb3a8367d1137b7');
    expect(sha(readFileSync(resolve(proofDir, 'seckill-controller-environment-source-binding-20261202.json'))))
      .toBe('3cd864274920237ded69a8e86d227b2297fa1c7e81960193a7529424851bd6bc');
  });

  it.each([
    'workers-ts/src/services/activity/SeckillSkuCatalogService.ts',
    'workers-ts/test/seckill-sku-catalog-postgres.test.ts',
    'workers-ts/test/public-product-estimate-source-continuity.test.ts',
    'workers-ts/test/bargain-detail-source-binding.test.ts',
    'view/uniapp-ts/scripts/terser-ws-source-continuity.test.cjs',
    'unrelated.ts',
  ])('passes other files through without widening this two-file proof: %s', other => {
    expect(projectSeckillDefaultPersonalDataPredecessor(other, 'unchanged source\n')).toBe('unchanged source\n');
  });
});
