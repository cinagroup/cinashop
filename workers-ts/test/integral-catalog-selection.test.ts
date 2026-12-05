import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it } from 'vitest';
import { StoreIntegralDao } from '../src/dao/activity/ActivityDaos';
import type { DB } from '../src/dao/BaseDao';

describe('integral storefront legacy catalogue SQL',()=>{
  it('binds a visible undeleted brand by base product without dropping its activity row',async()=>{
    const queries:Array<{text:string;params:unknown[]}>= [];
    const db=drizzle(async (text,params)=>{queries.push({text,params});return {rows:[]};}) as unknown as DB;
    await new StoreIntegralDao(db).list(2,5,{storeName:'积',priceOrder:'desc',salesOrder:'asc',range:{minimum:0,maximum:100},isHost:true});
    expect(queries).toHaveLength(1);
    const q=queries[0];
    expect(q.text).toContain('inner join "store_product" on "store_product"."id" = "store_integral"."product_id"');
    expect(q.text).toMatch(/left join "store_brand" on \("store_brand"\."id" = "store_product"\."brand_id" and "store_brand"\."is_show" = \$\d+ and "store_brand"\."is_del" = \$\d+\)/);
    expect(q.text).toContain('"store_product"."is_del"');
    expect(q.text).not.toContain('"store_product"."is_show"');
    expect(q.text).toContain('"store_integral"."is_host"');
    expect(q.text).toMatch(/order by "store_integral"\."integral" asc, "store_integral"\."price" desc, "store_integral"\."sales" asc, "store_integral"\."sort" desc, "store_integral"\."id" desc limit \$\d+ offset \$\d+/);
    expect(q.params.slice(0,2)).toEqual([1,0]); // JOIN visibility does not become a WHERE gate.
    expect(q.params).toContain('%积%');expect(q.params).toContain(100);
    expect(q.params.slice(-2)).toEqual([5,5]);
  });
});
