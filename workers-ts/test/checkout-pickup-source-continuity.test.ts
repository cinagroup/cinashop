import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectCheckoutPickupHistoricalInput} from './helpers/checkoutPickupHistoricalInput';
import {projectSearchDiscoveryHistoricalInput} from './helpers/searchDiscoveryHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({
  bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')
});
const proof=JSON.parse(physical('workers-ts/test/fixtures/checkout-pickup-store-proof-predecessors-20261204.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>;
};
describe('exact checkout pickup discovery and historical Admin Store proof successor (historical only)',()=>{
  it('pins only the twelve modified existing source files to the immutable previous release',()=>{
    expect(proof.predecessorCommit).toBe('c490d969f6392fc6b71e997fd4f0c7ebd5fc3998');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'view/uniapp-ts/scripts/checkout-runtime.test.cjs',
      'view/uniapp-ts/src/composables/useCheckout.ts',
      'view/uniapp-ts/src/pages/order/confirm.vue',
      'workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs',
      'workers-ts/src/controllers/api/v1/StoreOrderWriteoffController.ts',
      'workers-ts/test/admin-store-source-binding.test.ts',
      'workers-ts/test/helpers/homeCouponHistoricalInput.cjs',
      'workers-ts/test/helpers/migrationMergeCheckpointReport.ts',
      'workers-ts/test/helpers/migrationMergeSourceBinding.ts',
      'workers-ts/test/helpers/providerHistoricalInputs.ts',
      'workers-ts/test/helpers/wechatAppAuthorSourceBinding.ts',
      'workers-ts/test/home-coupon-source-continuity.test.ts'
    ]);
    expect(projectCheckoutPickupHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectCheckoutPickupHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const physicalCurrent=physical(row.file);
    const current=projectSearchDiscoveryHistoricalInput(row.file,physicalCurrent);expect(image(current)).toEqual(row.current);
    const prior=projectCheckoutPickupHistoricalInput(row.file,physicalCurrent);expect(image(prior)).toEqual(row.predecessor);
    expect(current).not.toBe(prior);
    for(const altered of [prior,physicalCurrent+'\n',physicalCurrent.slice(1),physicalCurrent.replace(/^[\s\S]/u,physicalCurrent[0]==='a'?'b':'a')])
      expect(()=>projectCheckoutPickupHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});
