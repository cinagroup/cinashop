import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectCatalogueAddressHistoricalInput} from './helpers/providerHistoricalInputs';
import {projectHomeCouponHistoricalInput} from './helpers/homeCouponHistoricalInput';
const root=resolve(import.meta.dirname,'../..'),physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex'),gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')});
const proof=JSON.parse(physical('workers-ts/test/fixtures/catalogue-address-route-tail-predecessors-20261204.json')) as {predecessorCommit:string;sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>};
describe('exact ordinary catalogue, address and route-tail successor (historical only)',()=>{
  it('pins the reviewed 17 existing source inputs to the previous release',()=>{
    expect(proof.predecessorCommit).toBe('7c4f5eca2a371f8f0d2ef2b8e7123d9ab08facee');
    expect(proof.sources.map(row=>row.file)).toEqual([
      '.github/workflows/worker-seckill-qr-delivery-pg16.yml',
      'view/pc-ts/src/pages/goods/GoodsList.vue','view/pc-ts/src/pages/user/AddressList.vue','view/pc-ts/test/auth-session.test.mjs',
      'view/uniapp-ts/scripts/category-catalog-runtime.test.cjs','view/uniapp-ts/src/pages/goods/list.vue','view/uniapp-ts/src/pages/user/address.vue',
      'workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs','workers-ts/src/controllers/api/v1/ProductController.ts',
      'workers-ts/src/dao/product/StoreProductDao.ts','workers-ts/src/models/searchers/product.ts','workers-ts/src/services/product/PublicCatalogService.ts',
      'workers-ts/src/services/product/StoreProductService.ts','workers-ts/src/services/user/UserCenterService.ts',
      'workers-ts/test/integration/UserCenterCompatibilityScenario.ts','workers-ts/test/presale-business-source-continuity.test.ts','workers-ts/test/reviewed-route-tail-source-binding.test.ts'
    ]);
    expect(projectCatalogueAddressHistoricalInput('./'+proof.sources[0].file,'unaltered')).toBe('unaltered');
    expect(projectCatalogueAddressHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects old or mutated complete images',row=>{
    const current=projectHomeCouponHistoricalInput(row.file,physical(row.file));expect(image(current)).toEqual(row.current);
    const prior=projectCatalogueAddressHistoricalInput(row.file,current);expect(image(prior)).toEqual(row.predecessor);
    expect(prior).not.toBe(current);
    for(const altered of [prior,current+'\n',current.slice(1)])expect(()=>projectCatalogueAddressHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});
