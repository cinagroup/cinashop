import { ValidateException } from '@/utils/errors';

/** The ordinary storefront is the only consumer of this input. Keep omitted
 * groups distinct from malformed groups, and never turn an invalid ID list
 * into an unrestricted DAO query. Preserve the caller's explicit product order. */
export interface OrdinaryCatalogueScope {
  ids?: number[];
  brandIds?: number[];
  labelIds?: number[];
}
const MAX_IDS = 100;
function scopeIds(query: URLSearchParams, key: string): number[] | undefined {
  const values = query.getAll(key);
  if (!values.length) return undefined;
  if (values.length !== 1) throw new ValidateException('商品筛选参数重复');
  const tokens = values[0].split(',');
  if (tokens.length > MAX_IDS || tokens.some(token => !/^[1-9]\d{0,9}$/.test(token) || Number(token) > 2147483647)) {
    throw new ValidateException('商品筛选ID须为规范正整数且不超过100项');
  }
  return [...new Set(tokens.map(Number))];
}
function aliasIds(query: URLSearchParams, key: string, alias: string): number[] | undefined {
  const primary = scopeIds(query, key), legacy = scopeIds(query, alias);
  if (primary && legacy && (primary.length !== legacy.length || primary.some(id => !legacy.includes(id)))) {
    throw new ValidateException('商品筛选范围冲突');
  }
  return primary ?? legacy;
}
export function ordinaryCatalogueScope(query: URLSearchParams): OrdinaryCatalogueScope {
  // Array-style variants are not our CSV wire format; treating them as
  // ordinary unknown keys would accidentally drop an explicitly supplied scope.
  for (const key of query.keys()) {
    if (/^(?:ids|productId|brand_id|brandId|store_label_id)\[/.test(key)) throw new ValidateException('商品筛选参数须使用逗号分隔');
  }
  return {
    ids: aliasIds(query, 'ids', 'productId'),
    brandIds: aliasIds(query, 'brand_id', 'brandId'),
    labelIds: scopeIds(query, 'store_label_id'),
  };
}
export function applyOrdinaryCatalogueScope(where: Record<string, unknown>, scope: OrdinaryCatalogueScope) {
  if (scope.ids !== undefined) where.ids = scope.ids;
  if (scope.brandIds !== undefined) where.ordinaryBrandIds = scope.brandIds;
  if (scope.labelIds !== undefined) where.ordinaryLabelIds = scope.labelIds;
}
