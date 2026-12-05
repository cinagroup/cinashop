import { describe, expect, it } from 'vitest';
import { couponCenterId,couponCenterQuery } from '@/services/activity/CouponCenterReadService';
const root='https://fixture.invalid/api/v2/coupons/center';
describe('coupon centre exact query contract',()=>{
  it('uses PHP defaults, independent sort modes, four scopes and expiry without product context',()=>{
    expect(couponCenterQuery(root)).toEqual({filter:'all',sort:'default',query:{page:1,limit:20,type:undefined,productId:0,brandId:0,defaultOrder:'1',timeOrder:'',priceOrder:''}});
    for(const type of ['-1','0','1','2','3']){
      const out=couponCenterQuery(root+'?type='+type+'&sort=latest-desc&page=2&limit=3');
      expect(out).toMatchObject({filter:type,sort:'latest-desc',query:{page:2,limit:3,type:Number(type),defaultOrder:'',timeOrder:'desc',priceOrder:'',productId:0,brandId:0}});
    }
    expect(couponCenterQuery(root+'?sort=value-asc').query).toMatchObject({defaultOrder:'',timeOrder:'',priceOrder:'asc'});
  });
  it.each(['?type=2&type=3','?type=','?type=04','?type=4','?sort=desc','?sort=default&sort=value-asc','?page=0','?page=01','?page=501&limit=20','?limit=0','?limit=21','?uid=2','?product_id=1','?brand_id=1'])('rejects ambiguous or foreign query %s',q=>{
    expect(()=>couponCenterQuery(root+q)).toThrow('领券中心资料无效');
  });
  it.each(['0','-1','01','4.5','1a','2147483648','',undefined])('rejects malformed receipt id %s',id=>expect(()=>couponCenterId(id)).toThrow());
  it('accepts signed integer identifiers only, including int32 maximum',()=>expect(couponCenterId('2147483647')).toBe(2147483647));
});
