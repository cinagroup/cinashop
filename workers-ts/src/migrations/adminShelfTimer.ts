// Optional installation by a dedicated NOLOGIN owner. Importing the PHP
// timer directory alone cannot take control of an existing Worker.
export const SHELF_TIMER_BODY = `
DECLARE
  original jsonb;
  saved jsonb;
  control jsonb;
  desired integer;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed'
     OR current_setting('session_replication_role')<>'origin' OR p_id<1
     OR NOT pg_try_advisory_xact_lock(784109,1)
     OR NOT EXISTS(SELECT FROM pg_class WHERE oid='public.system_timer'::regclass
       AND relkind='r' AND relpersistence='p' AND NOT relispartition AND NOT relhassubclass
       AND NOT relrowsecurity AND NOT relhasrules AND NOT relhastriggers)
    THEN RAISE EXCEPTION 'invalid timer catalog'; END IF;
  SELECT to_jsonb(b) INTO STRICT control FROM ONLY cinashop_shelf_timer.binding b WHERE singleton FOR UPDATE NOWAIT;
  SELECT to_jsonb(t) INTO original FROM ONLY public.system_timer t
    WHERE id=p_id AND mark='auto_show' AND type=1 AND (cycle='1' OR (control->'timer'<>'null'::jsonb
      AND cycle ~ '^([1-9]|[1-5][0-9])$')) AND is_del=0
      AND is_open IN (0,1) AND xmin::text=p_version FOR UPDATE NOWAIT;
  IF original IS NULL OR p_expected->'timer' IS DISTINCT FROM original
     OR p_expected->'binding' IS DISTINCT FROM control OR (p_expected->>'open') IS NULL
     OR p_expected->>'open' NOT IN ('0','1')
     OR (control->'timer'<>'null'::jsonb AND control->'timer' IS DISTINCT FROM original)
     OR EXISTS(SELECT FROM ONLY public.system_timer WHERE id<>p_id AND is_del=0 AND
       (lower(btrim(mark))='auto_show' OR btrim(name)=btrim(original->>'name')))
    THEN RETURN false; END IF;
  desired:=(p_expected->>'open')::integer;
  UPDATE ONLY public.system_timer t SET is_open=desired WHERE id=p_id
    RETURNING to_jsonb(t) INTO saved;
  IF saved IS DISTINCT FROM (original || jsonb_build_object('is_open',desired))
    THEN RAISE EXCEPTION 'timer update mismatch'; END IF;
  UPDATE ONLY cinashop_shelf_timer.binding SET timer=saved,
    changed_ms=greatest(changed_ms+1,floor(extract(epoch FROM clock_timestamp())*1000)::bigint)
    WHERE singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'timer binding missing'; END IF;
  RETURN true;
END
`;

export const ADMIN_SHELF_TIMER_SQL = `
CREATE SCHEMA cinashop_shelf_timer;
REVOKE ALL ON SCHEMA cinashop_shelf_timer FROM PUBLIC;
CREATE TABLE cinashop_shelf_timer.binding (
  singleton boolean PRIMARY KEY CHECK(singleton),
  timer jsonb,
  changed_ms bigint NOT NULL,
  CHECK ((timer IS NULL AND changed_ms=0) OR (jsonb_typeof(timer)='object' AND timer IS NOT NULL AND changed_ms>0))
);
REVOKE ALL ON cinashop_shelf_timer.binding FROM PUBLIC;
INSERT INTO cinashop_shelf_timer.binding VALUES(true,NULL,0);
CREATE FUNCTION cinashop_shelf_timer.set_open_v1(p_id integer,p_version text,p_expected jsonb)
RETURNS boolean LANGUAGE plpgsql STRICT VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$${SHELF_TIMER_BODY}$fn$;
REVOKE ALL ON FUNCTION cinashop_shelf_timer.set_open_v1(integer,text,jsonb) FROM PUBLIC;
`;
