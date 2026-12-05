import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectHomeCouponHistoricalInput} from './helpers/homeCouponHistoricalInput';
import {projectCheckoutPickupHistoricalInput} from './helpers/checkoutPickupHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({
  bytes:Buffer.byteLength(value),
  sha256:createHash('sha256').update(value).digest('hex'),
  gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')
});
const proof=JSON.parse(physical('workers-ts/test/fixtures/home-coupon-proof-predecessors-20261204.json')) as {
  predecessorCommit:string; sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>;
};
describe('exact home coupon discovery and historical MessageCenter proof successor (historical only)',()=>{
  it('pins only the twelve modified existing source files to the immutable previous release',()=>{
    expect(proof.predecessorCommit).toBe('8b728a7c0232c8e940f622f345151fa816714a89');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'view/uniapp-ts/scripts/diy-page-state-runtime.test.cjs',
      'view/uniapp-ts/src/pages/index/index.vue',
      'workers-ts/hosted-test/seckill-qr-delivery.vitest.mjs',
      'workers-ts/src/controllers/api/v1/UserActivityController.ts',
      'workers-ts/src/routes/v2/index.ts',
      'workers-ts/src/services/activity/V2CouponCompatibilityService.ts',
      'workers-ts/test/catalogue-address-route-tail-source-continuity.test.ts',
      'workers-ts/test/helpers/providerHistoricalInputs.ts',
      'workers-ts/test/helpers/seckillDefaultPersonalDataSourceBinding.cjs',
      'workers-ts/test/integral-coupon-work-source-continuity.test.ts',
      'workers-ts/test/message-center-source-binding.test.ts',
      'workers-ts/test/v2-coupon-compatibility-migration.test.ts'
    ]);
    expect(projectHomeCouponHistoricalInput('./'+proof.sources[0]!.file,'unmodified')).toBe('unmodified');
    expect(projectHomeCouponHistoricalInput('unrelated.ts','untouched')).toBe('untouched');
  });
  it.each(proof.sources)('restores $file exactly and rejects predecessor and corrupted complete images',row=>{
    const physicalCurrent=physical(row.file);
    const current=projectCheckoutPickupHistoricalInput(row.file,physicalCurrent);expect(image(current)).toEqual(row.current);
    const prior=projectHomeCouponHistoricalInput(row.file,physicalCurrent);expect(image(prior)).toEqual(row.predecessor);
    expect(current).not.toBe(prior);
    for(const altered of [prior,physicalCurrent+'\n',physicalCurrent.slice(1),physicalCurrent.replace(/^[\s\S]/u,physicalCurrent[0]==='a'?'b':'a')])
      expect(()=>projectHomeCouponHistoricalInput(row.file,altered)).toThrow('complete current source differs');
  });
});
