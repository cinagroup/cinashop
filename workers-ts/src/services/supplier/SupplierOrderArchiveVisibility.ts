import { sql } from 'drizzle-orm';

// Shared by the directory, detail and remark update. A local archive is
// meaningful only for the original buyer-removed, unpaid cancellation.
export const archiveType = 'supplier_order_archive';
export const archivePath = '/supplierapi/order/del/';
export const inSupplierDirectory = sql`(
  "store_order".paid <> 0 OR "store_order".status <> -2 OR "store_order".is_del <> 1 OR
  NOT EXISTS (SELECT 1 FROM public.system_log archive
    WHERE archive.type=${archiveType} AND archive.merchant_id="store_order".supplier_id
    AND archive.path=${archivePath}::text || "store_order".id::text || '/' || "store_order".add_time::text)
)`;
