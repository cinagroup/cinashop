import { describe, expect, it } from 'vitest';
import { searchDiscoveryRank, searchSuggestionKeyword } from '@/services/product/SearchDiscoveryReadService';
import { ValidateException } from '@/utils/errors';
import { readFileSync } from 'node:fs';

const parse = (value: string) => searchSuggestionKeyword(new URLSearchParams(value));

describe('bounded public search discovery', () => {
  it('retains the exact legacy keyword echo while rejecting ambiguous and oversized fields', () => {
    expect(parse('')).toBe('');
    expect(parse('page=2&limit=500')).toBe('');
    expect(parse('keyword=')).toBe('');
    expect(parse('keyword=++')).toBe('  ');
    expect(parse('keyword=%25')).toBe('%');
    expect(parse('keyword=%E6%8F%90%E7%A4%BA%25_%5C')).toBe('提示%_\\');
    expect(parse('keyword='+encodeURIComponent('名'.repeat(255)))).toBe('名'.repeat(255));
    expect(parse('keyword='+encodeURIComponent('😀'.repeat(127)+'x'))).toBe('😀'.repeat(127)+'x');
    for (const raw of ['keyword=a&keyword=b','keyword=one&keyword=one','Keyword=a','keyword%5B%5D=a',
      'keyword=a&keyword%5B0%5D=b','keyword=a&KEYWORD=b','keyword=%00','keyword=a%0A',
      'keyword=%09a','keyword=%7F','keyword='+encodeURIComponent('名'.repeat(256)),
      'keyword='+encodeURIComponent('😀'.repeat(128))]) {
      expect(() => parse(raw),raw).toThrow(ValidateException);
    }
  });
  it('preserves all legacy rank selector branches including default sales', () => {
    expect(['1','2','3','0','4','unknown','02',2,3,undefined].map(searchDiscoveryRank)).toEqual([
      'sales','star','collect','sales','sales','sales','star','star','collect','sales',
    ]);
  });
  it('binds only the registered advisory reads to the safe projection and keeps other recommendation routes', () => {
    const routes=readFileSync('src/routes/v1/index.ts','utf8');
    expect(routes).toContain('v1Routes.get("/search/keyword", PublicController.searchWords);');
    expect(routes).toContain('v1Routes.get("/search/recommend/:type", authMiddleware({ force: false, readOnly: true }), ProductController.searchRecommend);');
    expect(routes).toContain('v1Routes.get("/product/rank/:type", authMiddleware({ force: false }), ProductController.rankList);');
    const keyword=readFileSync('src/controllers/api/v1/PublicController.ts','utf8');
    expect(keyword).toContain('.suggestions(new URL(c.req.url).searchParams)');
    const rank=readFileSync('src/controllers/api/v1/ProductController.ts','utf8');
    expect(rank).toContain('.preview(c.get("uid") ?? 0, c.req.param("type"))');
    const service=readFileSync('src/services/product/SearchDiscoveryReadService.ts','utf8');
    expect(service.match(/REPEATABLE READ, READ ONLY/g)).toHaveLength(2);
    expect(service).toContain('publicOrdinaryProductIdentitySql()');
    expect(service).toContain('eq(storeProduct.pid, 0), eq(storeProduct.isVipProduct, 0)');
    expect(service).toContain('strpos(lower(${storeProduct.storeName}), lower(${term}::text))');
    expect(service).toContain('desc(storeProduct.sort), desc(storeProduct.sales), desc(storeProduct.id)');
    expect(service).toContain('{ strictOwners: true }');
    expect(service).toContain('preview_image: images[index]');
    expect(service).not.toContain('recordSearch');
  });
});
