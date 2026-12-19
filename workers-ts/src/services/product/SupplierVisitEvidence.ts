import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';

export type VisitProduct = { id: unknown; type: unknown; relationId: unknown };

// Capture only the owner that actually served this authenticated detail.
// If the product moved before the analytics task started, neither shop
// gets this event. Older schemas retain the normal private visit history.
export async function recordSupplierVisit(db: DbClient, product: VisitProduct | undefined,
  uid: number, productId: number, now: number, logId: number) {
  if (uid <= 0 || uid >= 1_000_000_000 || product?.type !== 2 || product.id !== productId
    || typeof product.relationId !== 'number' || !Number.isSafeInteger(product.relationId)
    || product.relationId <= 0 || product.relationId > 2147483647) return;
  const [catalog] = await db.execute(sql`SELECT to_regclass('public.supplier_product_visit_v1') IS NOT NULL AS ready`);
  if (!catalog?.ready) return;
  const [result] = await db.execute(sql`
    WITH eligible AS MATERIALIZED (
      SELECT l.id, p.relation_id, l.uid, l.product_id, l.add_time, l.xmin::text AS version
      FROM public.store_product_log l JOIN public.store_product p ON p.id=l.product_id
      JOIN public.system_supplier s ON s.id=p.relation_id
      WHERE l.id=${logId} AND l.uid=${uid} AND l.product_id=${productId} AND l.add_time=${now}
        AND l.type='visit' AND l.visit_num=1 AND l.delete_time IS NULL
        AND p.type=2 AND p.relation_id=${product.relationId} AND p.is_del=0 AND p.is_show=1 AND p.is_verify=1
        AND s.is_del=0 AND s.is_show=1
    ), inserted AS (
      INSERT INTO public.supplier_product_visit_v1(log_id,supplier_id,uid,product_id,visited_at,log_version)
        SELECT * FROM eligible RETURNING log_id,supplier_id,uid,product_id,visited_at,log_version
    ) SELECT NOT EXISTS (SELECT * FROM eligible EXCEPT SELECT * FROM inserted) AS valid`);
  if (result?.valid !== true) throw Error('商品访问归属写入核验失败');
}
