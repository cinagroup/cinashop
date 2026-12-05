import { PgDialect } from 'drizzle-orm/pg-core';
import type { DB } from '../src/dao/BaseDao';
import { StoreProductDao } from '../src/dao/product/StoreProductDao';
import { applyOrdinaryCatalogueScope, ordinaryCatalogueScope } from '../src/services/product/OrdinaryCatalogueInput';
import { describe, expect, it } from 'vitest';

describe('ordinary catalogue input and SQL selection', () => {
  const scope = (query: string) => ordinaryCatalogueScope(new URLSearchParams(query));
  it('preserves explicit list order and accepts the exact legacy product and brand aliases', () => {
    expect(scope('')).toEqual({ ids: undefined, brandIds: undefined, labelIds: undefined });
    expect(scope('productId=3,1,3&brandId=5,6&store_label_id=8,9')).toEqual({ ids:[3,1],brandIds:[5,6],labelIds:[8,9] });
    expect(scope('ids=2,1&productId=1,2&brandId=5,6&brand_id=6,5')).toEqual({ ids:[2,1],brandIds:[6,5],labelIds:undefined });
    expect(scope('ids=2147483647').ids).toEqual([2147483647]);
  });
  it.each([
    'ids=', 'ids=0', 'ids=-1', 'ids=1.5', 'ids=1e2', 'ids=01', 'ids=1%20', 'ids=%2B1',
    'productId=1,,2', 'ids=2147483648','ids=1&ids=2', 'ids=1&productId=2',
    'brand_id=1,0','brandId=1&brandId=1','brandId=1&brand_id=2',
    'store_label_id=abc','store_label_id=1&store_label_id=2', 'ids[]=1', 'brand_id[0]=1', 'store_label_id[]=1',
    'ids='+Array.from({length:101},(_,i)=>i+1).join(','),
  ])('rejects invalid supplied selection rather than silently dropping it: %s', query => {
    expect(() => scope(query)).toThrow();
  });
  // Query building only: no database/client, local PostgreSQL or PGlite.
  const dao = new StoreProductDao({} as DB), dialect = new PgDialect();
  it('builds two independent relation groups and a retained keyword/ID predicate', () => {
    const where: Record<string,unknown> = { status:1, store_name:'scope keyword' };
    applyOrdinaryCatalogueScope(where,scope('productId=31,32&brand_id=5,6&store_label_id=9,10'));
    const query = dialect.sqlToQuery(dao.buildWhere(where)!);
    expect(query.sql).toContain('store_product_relation WHERE type =');
    expect(query.sql.match(/store_product_relation WHERE type =/g)).toHaveLength(2);
    expect(query.sql).toContain('"store_product"."id" in');
    expect(query.sql).toContain('"store_product"."store_name" like');
    expect(query.sql).not.toContain('string_to_array');
    expect(query.params).toEqual(expect.arrayContaining([31,32,2,5,6,3,9,10,'%scope keyword%']));
  });
  it('does not change the predicates of existing shared-label, Out-label, or brand callers', () => {
    const prior = dialect.sqlToQuery(dao.buildWhere({storeLabelIds:[9,10]})!);
    expect(prior.sql).toContain('string_to_array');
    expect(prior.sql).not.toContain('store_product_relation');
    const out = dialect.sqlToQuery(dao.buildWhere({outStoreLabelIds:[9,10]})!);
    expect(out.sql).toContain('store_product_relation WHERE type =');
    expect(out.params).toEqual([3,9,10]);
    const brand = dialect.sqlToQuery(dao.buildWhere({brandId:[5,6]})!);
    expect(brand.sql).toContain('store_product_relation WHERE type =');
    expect(brand.params).toEqual([2,5,6]);
  });
});
