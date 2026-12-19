import { ValidateException } from '@/utils/errors';
import { supplierOrderListInput } from './SupplierOrderListInput';

const invalid = () => new ValidateException('供应商发票查询参数无效');
const allowed = ['page', 'limit', 'start_time', 'end_time', 'field', 'keyword', 'status'];

export function supplierInvoiceRequest(request: Request, path: string) {
  const { pathname, search, searchParams } = new URL(request.url);
  const length = request.headers.get('content-length');
  if (!['GET', 'HEAD'].includes(request.method) || pathname !== '/supplierapi/order/' + path ||
    request.body !== null || request.headers.has('transfer-encoding') || (length !== null && length !== '0')
    || search.length > 8192) throw invalid();
  if (path.startsWith('invoice_order_info/') && search === '?action=process') {
    if (['x-supplier-id', 'x-tenant-id', 'x-store-id', 'x-merchant-id', 'x-admin-id', 'x-method-override',
      'x-http-method-override', 'x-http-method'].some(name => request.headers.has(name))) throw invalid();
    return searchParams;
  }
  try { decodeURIComponent(search); } catch { throw invalid(); }
  for (const [key, value] of searchParams) {
    if (!allowed.includes(key) || searchParams.getAll(key).length !== 1 || /[\p{Cc}]/u.test(value)) throw invalid();
  }
  return searchParams;
}

export function supplierInvoiceId(request: Request, id: string | undefined) {
  if (!id || !/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) throw invalid();
  const params = supplierInvoiceRequest(request, 'invoice_order_info/' + id);
  if (params.size && params.get('action') !== 'process') throw invalid();
  return Number(id);
}

export function supplierInvoiceFilters(request: Request, action: 'chart' | 'list') {
  const params = supplierInvoiceRequest(request, 'invoice/' + action);
  const field = params.get('field') || 'all', keyword = (params.get('keyword') ?? '').trim();
  const status = params.get('status') || 'all';
  if (!['all', 'order_number', 'invoice_name'].includes(field) || [...keyword].length > 100 ||
    !['all', 'pending', 'refunded', '0', '1', '-1'].includes(status)) throw invalid();
  for (const key of ['page', 'limit']) if (params.has(key) && !/^[1-9]\d{0,4}$/.test(params.get(key)!)) throw invalid();
  // Time selectors use the same inclusive epoch seconds as the Supplier order screen.
  const { page, limit, start, end } = supplierOrderListInput({
    page: params.get('page') ?? '1', limit: params.get('limit') ?? '10',
    start_time: params.get('start_time') ?? '', end_time: params.get('end_time') ?? '',
  });
  const offset = (page - 1) * limit;
  if (offset > 10000 || (start === null) !== (end === null)
    || (start !== null && end !== null && end - start >= 366 * 86400)) throw invalid();
  return { page, limit, offset, start, end, field, keyword, status };
}

export type SupplierInvoiceFilters = ReturnType<typeof supplierInvoiceFilters>;
