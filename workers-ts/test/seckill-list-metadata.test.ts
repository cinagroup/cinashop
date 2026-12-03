import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it } from 'vitest';
import type { DbClient } from '../src/lib/di';
import { readSeckillListMetadata, seckillListDiscount } from '../src/services/activity/SeckillListMetadata';
import { seckillDetailStock } from '../src/services/activity/SeckillDetailStock';

describe('legacy public seckill list metadata', () => {
  it('binds original labels and brands to scoped product identities, deduplicates row labels, and only admits visible label media', async () => {
    const statements: { sql: string; params: unknown[] }[] = [];
    const db = drizzle(async (sql, params) => {
      statements.push({ sql, params });
      if (sql.includes('from "store_product"')) return { rows: [[10,0,0,81],[20,2,72,82],[30,2,73,83]] };
      if (sql.includes('from "store_brand"')) return { rows: [[81,'公开品牌']] };
      if (sql.includes('from "store_product_label"')) return { rows: [
        [5,'另一供应商',1,'','','','/static/private.png',2,73],
        [6,'本供应商',1,'','','','/static/own.png',2,72],
        [3,'公开图片',2,'','','','javascript:unsafe',0,0],
        [4,'公开文字',1,'','','','/static/label.png',0,0],
      ] };
      if (sql.includes('from "system_supplier"')) return { rows: [[72]] };
      throw Error('unexpected fixture statement');
    }) as unknown as DbClient;
    const refs = '5,6,4,3,3,7';
    const output = await readSeckillListMetadata(db, [
      { id:1,productId:10,type:0,relationId:0,storeLabelId:refs },
      { id:2,productId:20,type:2,relationId:72,storeLabelId:refs },
      { id:3,productId:30,type:2,relationId:72,storeLabelId:refs }, // mismatched relation
    ]);
    expect(output).toMatchObject([
      { brand_name:'公开品牌',store_label_id:refs.split(','),store_label:[
        { id:3,label_name:'公开图片',icon:'' },{ id:4,label_name:'公开文字',icon:'/static/label.png' },
      ] },
      { brand_name:'',store_label_id:refs.split(','),store_label:[
        { id:6,label_name:'本供应商',icon:'/static/own.png' },{ id:3,label_name:'公开图片',icon:'' },
        { id:4,label_name:'公开文字',icon:'/static/label.png' },
      ] },
      { brand_name:'',store_label_id:refs.split(','),store_label:[] },
    ]);
    expect(statements).toHaveLength(4);
    const [product,brand,label,supplier] = statements;
    expect(product.sql).toContain('"store_product"."is_del"');
    expect(product.params).toEqual([10,20,30,0]);
    expect(brand.params).toEqual([81,82,1,0]);
    expect(label.sql).toContain('"store_product_label"."status"');
    expect(label.sql).toContain('"store_product_label"."is_show"');
    expect(label.sql).toContain('order by "store_product_label"."sort" desc, "store_product_label"."id" asc');
    expect(label.params).toEqual([5,6,4,3,7,1,1]);
    expect(supplier.params).toEqual([72,1,0]);
  });
  it.each([
    ['8.89','9.00',9.8], ['0.00','10.00',0], ['1.00','0.00',10],
    ['1.00','3.00',3.3], ['9999999999.99','0.01',9999999999990], ['-1.00','3.00',-3.3],
  ] as const)('projects %s / %s with the original one-decimal truncation', (price, oldPrice, expected) => {
    expect(seckillListDiscount(price,oldPrice)).toBe(expected);
  });
  it('uses the exact original stock and ties-to-even display, including non-positive quota', () => {
    expect(seckillDetailStock(399,400)).toEqual({stock:399,percent:0.2});
    expect(seckillDetailStock(401,400)).toEqual({stock:401,percent:-0.2});
    expect(seckillDetailStock(-4,0)).toEqual({stock:0,percent:100});
    expect(()=>seckillListDiscount('1e2','9.00')).toThrow();
    expect(()=>seckillDetailStock(1,0)).toThrow();
  });
});
