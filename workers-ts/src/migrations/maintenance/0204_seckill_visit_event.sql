-- Explicit PG16 owner maintenance candidate only; never run by HTTP/bootstrap.
-- No privileges are granted by this DDL. A separate installation contract must
-- prove the target roles, catalog identity, receipt provenance and all writers.
-- The target schema is not a PHP-shared table or source data migration.
BEGIN;
SET LOCAL search_path TO pg_catalog,public,pg_temp;
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '15s';

CREATE TABLE public.seckill_visit_event_v1 (
  event_id pg_catalog.uuid PRIMARY KEY,
  uid integer NOT NULL,
  activity_id integer NOT NULL,
  base_product_id integer NOT NULL,
  created_at integer NOT NULL,
  state varchar(12) NOT NULL,
  processed_at integer,
  result varchar(16),
  CONSTRAINT sve_v1_key_ck CHECK (event_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT sve_v1_identity_ck CHECK (uid >= 0 AND activity_id > 0 AND base_product_id > 0 AND created_at > 0),
  CONSTRAINT sve_v1_state_ck CHECK (((state = 'pending' AND processed_at IS NULL AND result IS NULL) OR
    (state = 'processed' AND processed_at > 0 AND result IN ('inserted', 'incremented', 'throttled'))) IS TRUE)
);
CREATE INDEX sve_v1_pending_idx ON public.seckill_visit_event_v1 (created_at, event_id) WHERE state = 'pending';
REVOKE ALL ON TABLE public.seckill_visit_event_v1 FROM PUBLIC;

-- Only an initial pending receipt and one successful pending->processed
-- transition are legal. Identity, result and processed markers thereafter
-- remain immutable. Owner-only retention/repair is intentionally not defined.
CREATE FUNCTION public.seckill_visit_event_immutable_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $sve_immutable$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state IS DISTINCT FROM 'pending' OR NEW.processed_at IS NOT NULL OR NEW.result IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid initial seckill visit receipt' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP IS DISTINCT FROM 'UPDATE' THEN
    RAISE EXCEPTION 'Seckill visit receipt is immutable' USING ERRCODE='42501';
  END IF;
  IF OLD.state IS DISTINCT FROM 'pending' OR NEW.state IS DISTINCT FROM 'processed' OR
      OLD.event_id IS DISTINCT FROM NEW.event_id OR OLD.uid IS DISTINCT FROM NEW.uid OR
      OLD.activity_id IS DISTINCT FROM NEW.activity_id OR OLD.base_product_id IS DISTINCT FROM NEW.base_product_id OR
      OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'Invalid seckill visit receipt transition' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END;
$sve_immutable$;
REVOKE ALL ON FUNCTION public.seckill_visit_event_immutable_v1() FROM PUBLIC;
CREATE TRIGGER sve_v1_rows BEFORE INSERT OR UPDATE OR DELETE ON public.seckill_visit_event_v1
FOR EACH ROW EXECUTE FUNCTION public.seckill_visit_event_immutable_v1();
CREATE TRIGGER sve_v1_truncate BEFORE TRUNCATE ON public.seckill_visit_event_v1
FOR EACH STATEMENT EXECUTE FUNCTION public.seckill_visit_event_immutable_v1();
COMMIT;
