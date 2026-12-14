export const deliveryExportPrefix = '/adminapi/export/batchOrderDelivery/';
export const deliveryExportTemplate = deliveryExportPrefix + ':id/:queueType/:cacheType';

// Only the two carrier-file formats have order tracking authority. The
// courier and virtual formats carry personal or fulfillment secrets.
export function deliveryExportTarget(path: string) {
  if (!path.startsWith(deliveryExportPrefix)) return null;
  const match = /^([1-9]\d{0,9})\/(7\/3|8\/4)$/u.exec(path.slice(deliveryExportPrefix.length));
  if (!match || Number(match[1]) > 2147483647) return null;
  return { id: Number(match[1]), queueType: Number(match[2][0]), cacheType: Number(match[2][2]) };
}
