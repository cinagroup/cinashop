import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {projectErpCheckoutPredecessor,projectIntegralCouponWorkHistoricalInput} from './helpers/providerHistoricalInputs';
import {projectHomeCouponHistoricalInput} from './helpers/homeCouponHistoricalInput';
const root=resolve(import.meta.dirname,'../..'),physical=(file:string)=>readFileSync(resolve(root,file),'utf8');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:createHash('sha256').update(value).digest('hex'),gitBlobSha1:createHash('sha1').update('blob '+Buffer.byteLength(value)+'\0').update(value).digest('hex')});
const proof=JSON.parse(physical('workers-ts/test/fixtures/integral-coupon-work-predecessors-20261203.json')) as {predecessorCommit:string;sources:Array<{file:string;current:ReturnType<typeof image>;predecessor:ReturnType<typeof image>}>};
describe('exact integral exchange, coupon centre and Work detail successor (historical only)',()=>{
  it('pins all 22 reviewed predecessor files to the declared immutable release',()=>{
    expect(proof.predecessorCommit).toBe('a870d8e75e4ac74ceb9b6066f4c630ca6e32aa8d');
    expect(proof.sources.map(row=>row.file)).toEqual([
      'view/common/orderListState.ts','view/common/pcProductDetailContent.ts','view/pc-ts/src/pages/order/OrderList.vue','view/pc-ts/test/order-list-lifecycle.test.mjs',
      'view/uniapp-ts/scripts/integral-purchase-runtime.test.cjs','view/uniapp-ts/scripts/order-list-lifecycle.test.cjs','view/uniapp-ts/scripts/product-coupons-runtime.test.cjs',
      'view/uniapp-ts/src/composables/useProductCoupons.ts','view/uniapp-ts/src/config/navigation.ts','view/uniapp-ts/src/pages/order/list.vue',
      'view/uniapp-ts/src/pages/user/couponCenter.vue','view/uniapp-ts/src/pages/user/integral.vue',
      'workers-ts/src/controllers/api/v1/AdminEnterpriseWechatController.ts','workers-ts/src/controllers/api/v1/OrderController.ts',
      'workers-ts/src/routes/v2/index.ts','workers-ts/src/services/activity/StoreIntegralOrderService.ts','workers-ts/src/services/activity/V2CouponCompatibilityService.ts',
      'workers-ts/src/services/content/FabRouteRegistry.ts','workers-ts/src/services/order/StoreOrderCreateService.ts','workers-ts/src/services/work/EnterpriseWechatCatalogService.ts',
      'workers-ts/test/admin-fab-settings.test.ts','workers-ts/test/diy-home-frontend-migration.test.ts'
    ]);
    expect(projectIntegralCouponWorkHistoricalInput('./'+proof.sources[0].file,'unchanged')).toBe('unchanged');
    expect(projectIntegralCouponWorkHistoricalInput('unrelated.ts','unchanged')).toBe('unchanged');
  });
  it.each(proof.sources)('restores $file byte-for-byte and rejects both old and changed current input',row=>{
    const live=projectHomeCouponHistoricalInput(row.file,physical(row.file));
    const current=projectErpCheckoutPredecessor(row.file,live);
    if(row.file==='workers-ts/src/services/order/StoreOrderCreateService.ts'){
      expect(live).not.toBe(current);
      expect(()=>projectIntegralCouponWorkHistoricalInput(row.file,current)).toThrow('complete current source differs');
    }
    expect(image(current)).toEqual(row.current);
    const former=projectIntegralCouponWorkHistoricalInput(row.file,live);expect(image(former)).toEqual(row.predecessor);
    expect(former).not.toBe(current);
    for(const invalid of [former,live+'\n',live.slice(1)])expect(()=>projectIntegralCouponWorkHistoricalInput(row.file,invalid)).toThrow('complete current source differs');
  });
});
