import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';

type PresaleCouponPreview = {
  id: number;
  type: number;
  coupon_type: number;
  coupon_title: string;
  coupon_price: string;
  use_min_price: string;
  used: null | {
    id: number;
    cid: number;
    uid: number;
    start_time: number;
    end_time: number;
    use_time: number;
    status: string | null;
    is_fail: number;
  };
};

/** Read only the issues for the visible page inside the caller's catalog snapshot. */
export async function readPresaleCatalogCoupons(db: DbClient, productIds: number[], uid: number, now: number) {
  const previews = new Map<number, PresaleCouponPreview>();
  if (!productIds.length) return previews;
  // A PHP hasOne relation keeps the first wallet row for this issue/member. Use
  // the oldest id for deterministic results when historical duplicates exist.
  const wallet = uid > 0 ? sql`(
    SELECT jsonb_build_object(
      'id', w.id, 'cid', w.issue_coupon_id, 'uid', w.uid,
      'start_time', coalesce(floor(extract(epoch FROM w.start_time))::bigint, 0),
      'end_time', coalesce(floor(extract(epoch FROM w.end_time))::bigint, 0),
      'use_time', coalesce(floor(extract(epoch FROM w.use_time))::bigint, 0),
      'status', CASE w.status WHEN 0 THEN '未使用' WHEN 1 THEN '已使用' WHEN 2 THEN '已过期' END,
      'is_fail', w.is_fail
    ) FROM store_coupon_user w WHERE w.uid = ${uid} AND w.issue_coupon_id = issue.id
    ORDER BY w.id LIMIT 1
  )` : sql`NULL::jsonb`;
  const rows = await db.execute<PresaleCouponPreview & { product_id: number }>(sql`
    WITH contexts AS MATERIALIZED (
      SELECT p.id, ARRAY(
        WITH direct AS (
          SELECT ltrim(btrim(entry), '0') AS id FROM unnest(string_to_array(p.cate_id, ',')) AS ids(entry)
          WHERE btrim(entry) ~ '^[0-9]+$'
        )
        SELECT id FROM direct WHERE id <> ''
        UNION
        SELECT c.pid::text FROM direct JOIN store_product_category c
          ON c.id = CASE WHEN length(direct.id) BETWEEN 1 AND 10 THEN direct.id::bigint END
          WHERE c.pid > 0
      ) AS categories, ARRAY_REMOVE(ARRAY[b.id::text, b.pid::text], NULL) AS brands
      FROM store_product p LEFT JOIN store_brand b ON p.brand_id > 0 AND b.id = p.brand_id
      WHERE p.id IN (${sql.join(productIds.map(id => sql`${id}`), sql`, `)})
    )
    SELECT p.id AS product_id, issue.id, issue.coupon_type AS type, issue.type AS coupon_type,
      issue.coupon_title, issue.coupon_price::text, issue.use_min_price::text, ${wallet} AS used
    FROM contexts p
    CROSS JOIN LATERAL (
      SELECT i.id, i.type, i.coupon_type, i.coupon_title, i.coupon_price, i.use_min_price
      FROM store_coupon_issue i
      WHERE i.receive_type = 1 AND i.status = 1 AND i.is_del = 0
        AND (i.remain_count > 0 OR i.is_permanent = 1)
        AND ((coalesce(i.start_time, timestamp 'epoch') <= timestamp 'epoch' + ${now} * interval '1 second'
          AND i.end_time >= timestamp 'epoch' + ${now} * interval '1 second')
          OR (i.start_time IS NULL AND i.end_time IS NULL))
        AND (i.day > 0 OR (i.day = 0 AND i.use_end_time >= timestamp 'epoch' + ${now} * interval '1 second'))
        AND (i.coupon_type = 0
          OR p.id::text = ANY(string_to_array(i.legacy_product_ids, ','))
          OR p.id::text = ANY(string_to_array(i.product_id, ','))
          OR i.legacy_category_id::text = ANY(p.categories)
          OR string_to_array(i.category_id, ',') && p.categories
          OR (CASE WHEN i.legacy_brand_id <> 0 THEN ARRAY[i.legacy_brand_id::text]
              ELSE string_to_array(i.brand_id, ',') END) && p.brands)
      ORDER BY i.coupon_price DESC, i.sort DESC, i.id DESC LIMIT 1
    ) issue
  `);
  for (const { product_id, ...preview } of rows) previews.set(product_id, preview);
  return previews;
}
