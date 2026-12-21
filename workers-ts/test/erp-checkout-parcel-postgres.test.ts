import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { orderCreate } from '@/controllers/api/v1/OrderController';
import type { DbClient } from '@/lib/di';
import { printDocument, storeOrderCartInfo, storeOrderStatus, storeProductAttrValue } from '@/models/schema';
import { erpParcelIdentities } from '@/services/erp/ErpParcelIdentity';
import { createPcCheckoutQuoteFixture } from './helpers/pcCheckoutQuoteFixture';

// This uses the existing owned PG16 fixture with both protected origin
// triggers. The separate runtime suite exercises callbacks with synthetic
// projections; it cannot certify the native checkout transaction.
it.runIf(Boolean(process.env.TEST_FINANCE_POSTGRES_URL))(
  'freezes the SKU returned by the actual inventory write, independently of quote and later catalogue values',async()=>{
    const f=await createPcCheckoutQuoteFixture([storeOrderCartInfo,storeOrderStatus,printDocument]);
    try {
      await f.setConfig(Object.fromEntries(Object.keys(f.config).map(key=>[key,'0'])));
      f.app.post('/api/order/create/:key',orderCreate);
      Object.assign(f.env,{SEQUENCE:{idFromName:()=>'fixture',get:()=>({fetch:async()=>new Response('erp_parcel_checkout')})}});
      const request=async (path:string,body:object)=>{
        const response=await f.app.request(path,{method:'POST',headers:{'content-type':'application/json',
          'x-fixture-user':'11'},body:JSON.stringify(body)},f.env);
        return response.json() as Promise<{status:number;data:{orderKey:string;quoteToken:string}}>;
      };
      await f.db.update(storeProductAttrValue).set({code:'before'}).where(eq(storeProductAttrValue.id,1));
      const params={cartIds:[1],addressId:11,shippingType:1};
      const confirmed=await request('/api/order/confirm',params);
      expect(confirmed.status).toBe(200);
      await f.exec(`CREATE FUNCTION fixture_change_parcel_code() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN NEW.code:='at-checkout'; RETURN NEW; END $$;
        CREATE TRIGGER fixture_change_parcel_code BEFORE UPDATE OF stock ON public.store_product_attr_value
          FOR EACH ROW WHEN (NEW.id=1 AND NEW.stock < OLD.stock) EXECUTE FUNCTION fixture_change_parcel_code()`);
      const created=await request('/api/order/create/'+confirmed.data.orderKey,{...params,quoteToken:confirmed.data.quoteToken});
      expect(created.status).toBe(200);
      expect((await f.snapshot()).skus[0]).toMatchObject({stock:6,code:'at-checkout'});
      await f.db.update(storeProductAttrValue).set({code:'after'}).where(eq(storeProductAttrValue.id,1));
      const lines=await f.db.select().from(storeOrderCartInfo);
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0].cartInfo!)).toMatchObject({sku:{id:1,unique:'qared001',code:'at-checkout'}});
      const scope=await f.db.transaction(tx=>erpParcelIdentities(tx as unknown as DbClient,lines));
      expect(scope).toMatchObject([{unique:'qared001',code:'at-checkout',checkout:{skuId:1}}]);
    } finally {await f.close();}
  },30000);
