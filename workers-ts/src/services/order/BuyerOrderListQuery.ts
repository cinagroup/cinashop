import { ValidateException } from '@/utils/errors';

function parameter(query: URLSearchParams, key: string) {
  const values = query.getAll(key);
  if (values.length > 1) throw new ValidateException('订单查询参数重复');
  return values[0] ?? '';
}

function integer(query: URLSearchParams, key: string, min: number, max: number) {
  const raw = parameter(query, key);
  if (raw === '') return undefined;
  const value = Number(raw);
  if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new ValidateException('订单查询参数无效');
  }
  return value;
}

export function buyerOrderPage(query: URLSearchParams) {
  return {
    page: integer(query, 'page', 1, 2_147_483_647) ?? 1,
    limit: Math.min(integer(query, 'limit', 1, 2_147_483_647) ?? 10, 100),
  };
}

export function buyerOrderListQuery(query: URLSearchParams) {
  return {
    ...buyerOrderPage(query),
    type: integer(query, 'type', 0, 32767),
    status: integer(query, 'status', -3, 9),
    refundType: integer(query, 'refund_type', 0, 5) || undefined,
    search: parameter(query, 'search').trim(),
  };
}
