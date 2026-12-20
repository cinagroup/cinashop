// This installation is owner-only and independent of automatic startup.
// The runtime never needs UPDATE on order, marketing or inventory history
// just to exclude new references while the product is being removed.
export const purgeOwned = [
  'store_product_attr', 'store_product_attr_result', 'store_product_attr_value',
  'store_product_description', 'store_product_relation', 'store_product_coupon', 'store_product',
] as const;
export const purgeReferences = [
  'store_product_cate','store_product_category_brand',
  'store_cart','store_order_cart_info','store_order_product_coupon_reward','store_order_promotions',
  'store_order_writeoff','store_integral_order','store_product_reply','store_product_virtual',
  'store_product_stock_record','store_product_sku_retirement_log','store_branch_product',
  'store_branch_product_attr_value','store_activity_relation','store_newcomer','store_discounts_products',
  'store_promotions_auxiliary','store_coupon_product','store_seckill','store_combination','store_pink',
  'store_bargain','store_integral','luck_prize','system_article','live_goods',
  'out_product_write_replay','system_virtual_inventory_export',
] as const;
export const purgeLists = {
  video:['product_id'], store_discounts:['product_ids'], store_coupon_template:['product_ids'], community:['product_id'],
  store_coupon_issue:['product_id','legacy_product_ids'], store_promotions:['product_id','give_product_id'],
} as const;
export const purgeGuarded = [...purgeReferences,...Object.keys(purgeLists),
  'community_relevance','user_relation','store_order_outbox','system_config'];
const tables = (names:readonly string[])=>names.map(name=>'ONLY public.'+name).join(', ');
export const productPurgeFence = `BEGIN
  LOCK TABLE ${tables(purgeOwned)} IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  LOCK TABLE ${tables(purgeGuarded)}, ONLY public.store_product_label_auxiliary IN SHARE MODE NOWAIT;
END;`;

// The runtime has no SELECT on auxiliary product IDs. Expose only a
// dependency bit for a recycled platform product or a retained purge receipt.
export const productPurgeLabelBound = `
  SELECT EXISTS (SELECT FROM ONLY public.store_product_label_auxiliary WHERE product_id=$1)
    AND (EXISTS (SELECT FROM ONLY public.store_product WHERE id=$1 AND is_del=1
      AND type=0 AND relation_id=0 AND mer_id=0)
      OR EXISTS (SELECT FROM ONLY cinashop_product_purge.receipt WHERE product_id=$1))
`;

// Existing installations replace both guards atomically without rebuilding
// their immutable receipt table. Installation and grants remain owner-only.
export const ADMIN_PRODUCT_PURGE_GUARDS_SQL = `
CREATE OR REPLACE FUNCTION cinashop_product_purge.fence() RETURNS void LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$${productPurgeFence}$$;
REVOKE ALL ON FUNCTION cinashop_product_purge.fence() FROM PUBLIC;
CREATE OR REPLACE FUNCTION cinashop_product_purge.label_bound(integer) RETURNS boolean LANGUAGE sql
SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$${productPurgeLabelBound}$$;
REVOKE ALL ON FUNCTION cinashop_product_purge.label_bound(integer) FROM PUBLIC;
`;

export const ADMIN_PRODUCT_PURGE_SQL = `
CREATE SCHEMA cinashop_product_purge;
REVOKE ALL ON SCHEMA cinashop_product_purge FROM PUBLIC;
CREATE TABLE cinashop_product_purge.receipt (
  product_id integer PRIMARY KEY CHECK (product_id>0),
  request_id uuid NOT NULL UNIQUE,
  actor integer NOT NULL CHECK (actor>0),
  revision text NOT NULL CHECK (revision ~ '^[a-f0-9]{64}$'),
  seal text NOT NULL CHECK (seal ~ '^[a-f0-9]{64}$'),
  counts jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON cinashop_product_purge.receipt FROM PUBLIC;
${ADMIN_PRODUCT_PURGE_GUARDS_SQL}
`;
