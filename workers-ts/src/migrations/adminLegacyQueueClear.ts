// Optional, atomic installation by a dedicated NOLOGIN owner with SELECT
// and UPDATE(status) only. Runtime retains read-only grants on queue_list.
export const QUEUE_CLEAR_BODY = `
DECLARE
  original jsonb;
  saved jsonb;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed'
    OR current_setting('session_replication_role')<>'origin' OR p_id<1 OR p_type NOT BETWEEN 1 AND 10
    OR NOT EXISTS(SELECT FROM pg_class WHERE oid='public.queue_list'::regclass
      AND relkind='r' AND relpersistence='p' AND NOT relispartition AND NOT relhassubclass
      AND NOT relrowsecurity AND NOT relhasrules AND NOT relhastriggers)
    THEN RAISE EXCEPTION 'invalid queue catalog'; END IF;
  SELECT to_jsonb(q) INTO original FROM ONLY public.queue_list q
    WHERE id=p_id AND type=p_type AND source='admin' AND status=3 AND is_del=0
      AND add_time>=0 AND (finish_time=0 OR finish_time>=add_time) AND xmin::text=p_version FOR UPDATE NOWAIT;
  IF original IS NULL OR encode(sha256(convert_to((original-'status')::text,'UTF8')),'hex')<>p_digest
    OR (SELECT count(*) FROM ONLY public.queue_list WHERE id=p_id)<>1 THEN RETURN false; END IF;
  UPDATE ONLY public.queue_list q SET status=4 WHERE id=p_id AND type=p_type AND status=3
    RETURNING to_jsonb(q) INTO saved;
  IF saved IS DISTINCT FROM (original || '{"status":4}'::jsonb)
    THEN RAISE EXCEPTION 'queue update mismatch'; END IF;
  RETURN true;
END
`;

export const ADMIN_QUEUE_CLEAR_SQL = `
CREATE SCHEMA cinashop_queue;
REVOKE ALL ON SCHEMA cinashop_queue FROM PUBLIC;
CREATE FUNCTION cinashop_queue.clear_failed_v1(p_id integer,p_type integer,p_version text,p_digest text)
RETURNS boolean LANGUAGE plpgsql STRICT VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$${QUEUE_CLEAR_BODY}$fn$;
REVOKE ALL ON FUNCTION cinashop_queue.clear_failed_v1(integer,integer,text,text) FROM PUBLIC;
`;
