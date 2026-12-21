-- Owner maintenance step. Never backfill from the current owner of a product.
-- The analytics writer needs INSERT and SELECT for RETURNING. The supplier read role needs SELECT.
BEGIN;
SET LOCAL search_path TO pg_catalog,public,pg_temp;
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '15s';
CREATE TABLE public.supplier_product_visit_v1 (
  log_id integer PRIMARY KEY REFERENCES public.store_product_log(id) ON DELETE CASCADE,
  supplier_id integer NOT NULL CHECK (supplier_id > 0),
  uid integer NOT NULL CHECK (uid BETWEEN 1 AND 999999999),
  product_id integer NOT NULL CHECK (product_id > 0),
  visited_at integer NOT NULL CHECK (visited_at > 0),
  log_version text NOT NULL CHECK (log_version ~ '^[0-9]{1,10}$')
);
CREATE INDEX spv_v1_customer_product ON public.supplier_product_visit_v1
  (supplier_id, uid, product_id, visited_at DESC);
REVOKE ALL ON TABLE public.supplier_product_visit_v1 FROM PUBLIC;
COMMIT;
