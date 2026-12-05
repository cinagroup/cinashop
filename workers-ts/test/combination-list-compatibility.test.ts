import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it } from 'vitest';
import { StoreCombinationDao } from '../src/dao/activity/ActivityDaos';
import type { DB } from '../src/dao/BaseDao';

describe('legacy combination public list selection', () => {
  it('binds base price, old price and brand in the real SQL before stable inclusive pagination', async () => {
    const queries: { statement: string; params: unknown[] }[] = [];
    const db = drizzle(async (statement, params) => {
      queries.push({ statement, params });
      return { rows: [[31,70,0,0,'活动','/static/product.png','5.00',3,4,10,2,'20.00','12.00',77]] };
    }) as unknown as DB;
    const now = new Date('2026-12-03T10:00:00.000Z');
    const rows = await new StoreCombinationDao(db).list(2, 3, now);
    expect(rows).toEqual([{ id:31,productId:70,type:0,relationId:0,storeName:'活动',image:'/static/product.png',
      price:'5.00',people:3,quota:4,quotaShow:10,stock:2,otPrice:'20.00',productPrice:'12.00',baseBrandId:77 }]);
    expect(queries).toHaveLength(1);
    const { statement, params } = queries[0];
    expect(statement).toContain('inner join "store_product" on "store_product"."id" = "store_combination"."product_id"');
    expect(statement).toContain('"store_product"."ot_price", "store_product"."price", "store_product"."brand_id"');
    expect(statement).toContain('"store_product"."is_del" = $4');
    expect(statement).toContain('"store_combination"."start_time" <= $5');
    expect(statement).toContain('"store_combination"."stop_time" >= $6');
    expect(statement).not.toContain('is null');
    expect(statement).toContain('order by "store_combination"."sort" desc, "store_combination"."id" desc limit $7 offset $8');
    expect(params).toEqual([1,1,0,0,now.toISOString(),now.toISOString(),3,3]);
  });
});
