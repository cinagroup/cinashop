/**
 * HTTP entries only. The original API menu resolver must retain its own
 * interpretation of numeric grants, even when an old URL becomes executable.
 */
const reads = new Map([
  ['/adminapi/order/invoice/chart', 'invoice.view'],
  ['/adminapi/order/invoice/list', 'invoice.view'],
  ['/adminapi/order/invoice_order_info/:id', 'invoice.view'],
  ['/adminapi/finance/recharge', 'recharge_order.view'],
  ['/adminapi/finance/recharge/user_recharge', 'recharge_order.view'],
  ['/adminapi/finance/finance/commission_list', 'commission.view'],
  ['/adminapi/finance/finance/user_info/:id', 'commission.view'],
  ['/adminapi/finance/finance/extract_list/:id', 'commission.view'],
  ['/adminapi/finance/flow/get_list', 'capital_flow.view'],
  ['/adminapi/marketing/point_record', 'integral_log.view'],
]);
const writes = new Map<string, readonly [string, string]>([
  ['/adminapi/order/invoice/set/:id', ['POST', 'invoice.manage']],
  ['/adminapi/finance/flow/set_mark/:id', ['POST', 'capital_flow.manage']],
]);

/** undefined means outside these routes. null explicitly denies a wrong verb or ID. */
export function legacyReportPermission(method: string, path: string): string | null | undefined {
  const separator = path.lastIndexOf('/') + 1;
  const template = path.slice(0, separator) + ':id';
  const dynamic = reads.has(template) || writes.has(template);
  const key = dynamic ? template : path;
  if (dynamic && path !== template) {
    const id = path.slice(separator);
    if (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647) return null;
  }
  const read = reads.get(key);
  if (read) return ['GET', 'HEAD'].includes(method.toUpperCase()) ? read : null;
  const write = writes.get(key);
  if (write) return method.toUpperCase() === write[0] ? write[1] : null;
  return undefined;
}
