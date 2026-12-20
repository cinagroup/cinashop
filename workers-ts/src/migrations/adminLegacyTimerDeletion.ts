// Optional owner-only installation. The admin HTTP role keeps SELECT-only
// access to the imported table. The NOLOGIN owner needs SELECT and UPDATE(is_del).
export const TIMER_DELETE_BODY = `
DECLARE
  original jsonb;
  saved jsonb;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed'
     OR current_setting('session_replication_role')<>'origin' OR p_id<1
     OR NOT EXISTS(SELECT FROM pg_class WHERE oid='public.system_timer'::regclass
       AND relkind='r' AND relpersistence='p' AND NOT relispartition AND NOT relhassubclass
       AND NOT relrowsecurity AND NOT relhasrules AND NOT relhastriggers)
    THEN RAISE EXCEPTION 'invalid timer catalog'; END IF;
  SELECT to_jsonb(t) INTO original FROM ONLY public.system_timer t
    WHERE id=p_id AND is_open=0 AND is_del=0 AND xmin::text=p_version FOR UPDATE NOWAIT;
  IF original IS NULL OR original IS DISTINCT FROM p_expected THEN RETURN false; END IF;
  UPDATE ONLY public.system_timer t SET is_del=1 WHERE id=p_id AND is_open=0 AND is_del=0
    RETURNING to_jsonb(t) INTO saved;
  IF saved IS DISTINCT FROM (original || '{"is_del":1}'::jsonb)
    THEN RAISE EXCEPTION 'timer update mismatch'; END IF;
  RETURN true;
END
`;

export const ADMIN_TIMER_DELETE_SQL = `
CREATE SCHEMA cinashop_timer;
REVOKE ALL ON SCHEMA cinashop_timer FROM PUBLIC;
CREATE FUNCTION cinashop_timer.remove_closed_v1(p_id integer,p_version text,p_expected jsonb)
RETURNS boolean LANGUAGE plpgsql STRICT VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$${TIMER_DELETE_BODY}$fn$;
REVOKE ALL ON FUNCTION cinashop_timer.remove_closed_v1(integer,text,jsonb) FROM PUBLIC;
`;
