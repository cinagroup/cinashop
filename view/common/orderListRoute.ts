export type OrderListFilter = 0 | 1 | 2 | 3 | 4 | undefined;
export type OrderListType = 4 | undefined;
export interface OrderListRouteQuery { status?: unknown; type?: unknown; order_type?: unknown }

export function orderListFilter(value: unknown): OrderListFilter {
  if (value === undefined) return undefined;
  if ((typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 4)
    || (typeof value === 'string' && /^[0-4]$/.test(value))) return Number(value) as OrderListFilter;
  throw Error('订单筛选链接无效，请选择列表状态');
}

export function orderListType(value: unknown): OrderListType {
  if (value === undefined) return undefined;
  if (value === '4' || value === 4) return 4;
  throw Error('订单业务类型无效，请重新打开列表');
}

export function orderListQuery(query: OrderListRouteQuery): OrderListFilter {
  if (query.status !== undefined && query.type !== undefined) throw Error('订单筛选参数重复，请重新选择状态');
  return orderListFilter(query.status !== undefined ? query.status : query.type);
}

export function orderListHashQuery(hash: string): OrderListRouteQuery | null {
  const value = hash.replace(/^#/, ''), index = value.indexOf('?');
  if ((index < 0 ? value : value.slice(0, index)) !== '/pages/order/list') return null;
  if (hash.length > 8192) throw Error('订单筛选链接无效');
  const params = new URLSearchParams(index < 0 ? '' : value.slice(index + 1));
  const query: OrderListRouteQuery = {};
  for (const key of ['status', 'type', 'order_type'] as const) {
    const values = params.getAll(key);
    if (values.length) query[key] = values.length === 1 ? values[0] : values;
  }
  return query;
}

export function orderListHash(hash: string): { status: OrderListFilter; orderType?: 4 } | null {
  const query = orderListHashQuery(hash);
  if (!query) return null;
  const orderType = orderListType(query.order_type);
  return { status: orderListQuery(query), ...(orderType === undefined ? {} : { orderType }) };
}

export const exchangeOrderListPath = '/pages/order/list?order_type=4';

/** Only the historical order-list URL used type=4 to select exchange orders. */
export function legacyExchangeOrderList(path: string, query: string): string | null {
  if (path !== '/pages/goods/order_list/index') return null;
  if (query.length > 8192) return '';
  const params = new URLSearchParams(query);
  const types = params.getAll('type');
  if (types.length && params.has('order_type')) return '';
  if (!types.includes('4')) return null;
  if (types.length !== 1) return '';
  params.delete('type');
  params.set('order_type', '4');
  const destination = '/pages/order/list?' + params.toString();
  try { orderListHash(destination); return destination; } catch { return ''; }
}
