/**
 * HTTP entries only. The original API menu resolver must retain its own
 * interpretation of numeric grants, even when an old URL becomes executable.
 */
const reads = new Map([
  ['/adminapi/order/info/:id', 'order.view'],
  ['/adminapi/order/split_order/:id', 'order.view'],
  ['/adminapi/order/split_cart_info/:id', 'order.view'],
  ['/adminapi/user/member_batch/index', 'paid_membership.view'],
  ['/adminapi/user/member_card/index/:card_batch_id', 'paid_membership.view'],
  ['/adminapi/user/member/record', 'paid_membership.view'],
  ['/adminapi/order/delivery_order/list', 'city_delivery_record.view'],
  ['/adminapi/order/delivery_order/info/:id', 'city_delivery_record.view'],
  ['/adminapi/product/user_label', 'product.view'],
  ['/adminapi/export/storeCombination', 'combination_export.view'],
  ['/adminapi/supplier/extract/transfer/:id', 'supplier_extract.manage'],
  ['/adminapi/marketing/coupon/grant', 'coupon.view'],
  ['/adminapi/marketing/coupon/copy/:id', 'coupon.view'],
  ['/adminapi/marketing/coupon/released/issue_log/:id', 'coupon_record.view'],
  ['/adminapi/marketing/coupon/user', 'coupon_record.view'],
  ['/adminapi/finance/extract', 'extract.view'],
  ['/adminapi/supplier/order/list', 'order.view'],
  ['/adminapi/supplier/order/info/:id', 'order.view'],
  ['/adminapi/supplier/order/status/:id', 'order.view'],
  ['/adminapi/supplier/order/split_order/:id', 'order.view'],
  ['/adminapi/supplier/home/header', 'supplier_order_statistics.view'],
  ['/adminapi/supplier/home/order', 'supplier_order_statistics.view'],
  ['/adminapi/supplier/home/order_channel', 'supplier_order_statistics.view'],
  ['/adminapi/supplier/home/order_type', 'supplier_order_statistics.view'],
  ['/adminapi/supplier/home/supplier', 'supplier_order_statistics.view'],
  ['/adminapi/supplier/flowing_water/fund_record', 'supplier_bill.view'],
  ['/adminapi/supplier/flowing_water/fund_record_info', 'supplier_bill.view'],
  ['/adminapi/export/supplierWaterRecord', 'supplier_bill.view'],
  ['/adminapi/supplier/flowing_water/list', 'supplier_capital.view'],
  ['/adminapi/export/supplierWaterExport', 'supplier_capital.view'],
  ['/adminapi/order/invoice/chart', 'invoice.view'],
  ['/adminapi/order/invoice/list', 'invoice.view'],
  ['/adminapi/order/invoice_order_info/:id', 'invoice.view'],
  ['/adminapi/finance/recharge', 'recharge_order.view'],
  ['/adminapi/finance/recharge/user_recharge', 'recharge_order.view'],
  ['/adminapi/finance/finance/commission_list', 'commission.view'],
  ['/adminapi/finance/finance/user_info/:id', 'commission.view'],
  ['/adminapi/finance/finance/extract_list/:id', 'commission.view'],
  ['/adminapi/finance/flow/get_list', 'capital_flow.view'],
  ['/adminapi/marketing/integral', 'integral_log.view'],
  ['/adminapi/marketing/integral/statistics', 'integral_log.view'],
  ['/adminapi/marketing/integral/order/list', 'order.view'],
  ['/adminapi/marketing/integral/order/chart', 'order.view'],
]);
const writes = new Map<string, readonly [string, string]>([
  ['/adminapi/user/member_batch/save/:id', ['POST', 'paid_membership.manage']],
  ['/adminapi/user/member_ship/save/:id', ['POST', 'paid_membership.manage']],
  ['/adminapi/user/member_ship/delete/:id', ['DELETE', 'paid_membership.manage']],
  ['/adminapi/marketing/activity_frame/save/:id', ['POST', 'activity_frame.manage']],
  ['/adminapi/marketing/activity_frame/del/:id', ['DELETE', 'activity_frame.manage']],
  ['/adminapi/marketing/activity_background/save/:id', ['POST', 'activity_background.manage']],
  ['/adminapi/marketing/activity_background/del/:id', ['DELETE', 'activity_background.manage']],
  ['/adminapi/marketing/coupon/save_coupon', ['POST', 'coupon.manage']],
  ['/adminapi/marketing/coupon/released/status/:id', ['PUT', 'coupon.manage']],
  ['/adminapi/marketing/coupon/released/:id', ['DELETE', 'coupon.manage']],
  ['/adminapi/marketing/coupon/save', ['POST', 'coupon_template.manage']],
  ['/adminapi/marketing/coupon/status/:id', ['PUT', 'coupon_template.manage']],
  ['/adminapi/marketing/coupon/del/:id', ['DELETE', 'coupon_template.manage']],
  ['/adminapi/marketing/coupon/issue/:id', ['POST', 'coupon_template_issue.manage']],
  ['/adminapi/product/product/product_show', ['PUT', 'product.manage']],
  ['/adminapi/product/product/product_unshow', ['PUT', 'product.manage']],
  ['/adminapi/product/product/setDeliveryType', ['PUT', 'product.manage']],
  ['/adminapi/finance/extract/refuse/:id', ['PUT', 'extract.manage']],
  ['/adminapi/finance/extract/adopt/:id', ['PUT', 'extract.manage']],
  ['/adminapi/supplier/flowing_water/mark/:id', ['PUT', 'supplier_capital.manage']],
  ['/adminapi/marketing/integral/batch', ['POST', 'integral_batch.manage']],
  ['/adminapi/order/invoice/set/:id', ['POST', 'invoice.manage']],
  ['/adminapi/finance/flow/set_mark/:id', ['POST', 'capital_flow.manage']],
]);

/** undefined means outside these routes. null explicitly denies a wrong verb or ID. */
export function legacyReportPermission(method: string, path: string): string | null | undefined {
  const show = '/adminapi/product/product/set_show/';
  if (path.startsWith(show)) {
    const suffix = path.slice(show.length);
    const match = /^([1-9][0-9]{0,9})\/[01]$/u.exec(suffix);
    const valid = suffix === ':id/:is_show' || (match && Number(match[1]) <= 2_147_483_647);
    return valid && method.toUpperCase() === 'PUT' ? 'product.manage' : null;
  }
  const separator = path.lastIndexOf('/') + 1;
  const prefix = path.slice(0, separator);
  const template = prefix + (prefix === '/adminapi/user/member_card/index/' ? ':card_batch_id' : ':id');
  const dynamic = reads.has(template) || writes.has(template);
  const key = dynamic ? template : path;
  if (dynamic && path !== template) {
    const id = path.slice(separator);
    const create = key.endsWith('/save/:id') && id === '0';
    if (!create && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647)) return null;
  }
  const read = reads.get(key);
  if (read) return ['GET', 'HEAD'].includes(method.toUpperCase()) ? read : null;
  const write = writes.get(key);
  if (write) return method.toUpperCase() === write[0] ? write[1] : null;
  return undefined;
}
