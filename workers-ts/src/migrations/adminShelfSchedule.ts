// Install after the shelf switch, under a different NOLOGIN role with column
// grants for definitions. The switch function keeps its single-column owner.
export const SHELF_SCHEDULE_BODY = `
DECLARE
  original jsonb;
  control jsonb;
  saved jsonb;
  desired jsonb;
  ts integer;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed'
     OR current_setting('session_replication_role')<>'origin' OR p_id<0
     OR NOT pg_try_advisory_xact_lock(784109,1)
     OR NOT EXISTS(SELECT FROM pg_class WHERE oid='public.system_timer'::regclass
       AND relkind='r' AND relpersistence='p' AND NOT relispartition AND NOT relhassubclass
       AND NOT relrowsecurity AND NOT relhasrules AND NOT relhastriggers)
    THEN RAISE EXCEPTION 'invalid schedule catalog'; END IF;
  SELECT to_jsonb(b) INTO STRICT control FROM ONLY cinashop_shelf_timer.binding b WHERE singleton FOR UPDATE NOWAIT;
  desired:=p_expected->'definition';
  IF p_expected->'binding' IS DISTINCT FROM control
     OR desired IS DISTINCT FROM jsonb_build_object('type',1,'mark','auto_show',
       'is_open',desired->'is_open','name',desired->>'name','title',desired->>'title','cycle',desired->>'cycle')
     OR coalesce(desired->'is_open' NOT IN ('0'::jsonb,'1'::jsonb),true)
     OR coalesce(desired->>'cycle','') !~ '^([1-9]|[1-5][0-9])$'
     OR coalesce(length(btrim(desired->>'name')),0) NOT BETWEEN 1 AND 50
     OR coalesce(length(desired->>'title'),256)>255
     OR EXISTS(SELECT FROM ONLY public.system_timer WHERE (p_id=0 OR id<>p_id) AND is_del=0 AND
       (lower(btrim(mark))='auto_show' OR btrim(name)=desired->>'name'))
    THEN RETURN false; END IF;
  ts:=floor(extract(epoch FROM clock_timestamp()))::integer;
  IF p_id=0 THEN
    IF p_version<>'' OR control->'timer'<>'null'::jsonb OR p_expected->'timer' IS DISTINCT FROM 'null'::jsonb
      THEN RETURN false; END IF;
    INSERT INTO public.system_timer AS t (name,mark,type,title,is_open,cycle,add_time,update_execution_time)
      VALUES(desired->>'name','auto_show',1,desired->>'title',(desired->>'is_open')::smallint,desired->>'cycle',ts,ts)
      RETURNING to_jsonb(t) INTO saved;
    IF (saved->>'id')::integer<1 THEN RAISE EXCEPTION 'invalid schedule ID'; END IF;
    original:=jsonb_build_object('id',saved->'id','add_time',ts,'is_del',0,'last_execution_time',0);
  ELSE
    SELECT to_jsonb(t) INTO original FROM ONLY public.system_timer t
      WHERE id=p_id AND mark='auto_show' AND type=1 AND cycle ~ '^([1-9]|[1-5][0-9])$' AND is_del=0
        AND is_open IN (0,1) AND xmin::text=p_version FOR UPDATE NOWAIT;
    IF original IS NULL OR p_expected->'timer' IS DISTINCT FROM original
      OR (control->'timer'<>'null'::jsonb AND control->'timer' IS DISTINCT FROM original)
      THEN RETURN false; END IF;
    UPDATE ONLY public.system_timer t SET name=desired->>'name',title=desired->>'title',
      is_open=(desired->>'is_open')::smallint,cycle=desired->>'cycle',update_execution_time=ts
      WHERE id=p_id RETURNING to_jsonb(t) INTO saved;
  END IF;
  IF saved IS DISTINCT FROM (original || desired || jsonb_build_object('update_execution_time',ts))
    THEN RAISE EXCEPTION 'schedule write mismatch'; END IF;
  UPDATE ONLY cinashop_shelf_timer.binding SET timer=saved,
    changed_ms=greatest(changed_ms+1,floor(extract(epoch FROM clock_timestamp())*1000)::bigint)
    WHERE singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'schedule binding missing'; END IF;
  RETURN true;
END
`;

export const ADMIN_SHELF_SCHEDULE_SQL = `
CREATE SCHEMA cinashop_shelf_schedule;
REVOKE ALL ON SCHEMA cinashop_shelf_schedule FROM PUBLIC;
CREATE FUNCTION cinashop_shelf_schedule.define_v1(p_id integer,p_version text,p_expected jsonb)
RETURNS boolean LANGUAGE plpgsql STRICT VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$${SHELF_SCHEDULE_BODY}$fn$;
REVOKE ALL ON FUNCTION cinashop_shelf_schedule.define_v1(integer,text,jsonb) FROM PUBLIC;
`;
