// Install atomically under a dedicated NOLOGIN owner. UPDATE is needed for
// the storage table lock. The only exposed operation inserts dormant records.
export const INVENTORY_BODY=`
DECLARE
  ids integer[];
  size integer;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed'
    OR current_setting('session_replication_role')<>'origin'
    OR p_kind NOT IN (2,3,4) OR jsonb_typeof(p_items)<>'array'
    OR abs(extract(epoch from clock_timestamp())-p_time)>15
    OR NOT EXISTS(SELECT FROM pg_locks WHERE pid=pg_backend_pid() AND granted
      AND relation='public.system_attachment'::regclass AND mode='ShareLock')
    OR (SELECT count(*) FROM pg_locks WHERE pid=pg_backend_pid() AND granted
      AND mode='ShareRowExclusiveLock' AND relation IN ('public.system_admin'::regclass,'public.system_role'::regclass))<>2
    THEN RAISE EXCEPTION 'invalid inventory transaction'; END IF;
  size:=jsonb_array_length(p_items);
  IF size NOT BETWEEN 1 AND 1000 OR EXISTS(
    SELECT FROM jsonb_array_elements(p_items) a(v)
      WHERE jsonb_typeof(v)<>'object' OR v-ARRAY['name','region']<>'{}'::jsonb
        OR jsonb_typeof(v->'name') IS DISTINCT FROM 'string'
        OR jsonb_typeof(v->'region') IS DISTINCT FROM 'string'
        OR (v->>'name') COLLATE "C" !~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$'
        OR (v->>'region') COLLATE "C" !~ '^[a-z][a-z0-9-]{0,62}$')
    OR (SELECT count(DISTINCT v->>'name') FROM jsonb_array_elements(p_items) a(v))<>size
    THEN RAISE EXCEPTION 'invalid inventory entries'; END IF;
  LOCK TABLE ONLY public.system_storage IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  IF NOT EXISTS(SELECT FROM pg_class WHERE oid='public.system_storage'::regclass
      AND relkind='r' AND relpersistence='p' AND NOT relispartition AND NOT relhassubclass
      AND NOT relrowsecurity AND NOT relhasrules AND NOT relhastriggers)
    OR NOT EXISTS(SELECT FROM pg_class WHERE oid='public.system_attachment'::regclass
      AND relkind='r' AND relpersistence='p' AND NOT relispartition AND NOT relhassubclass AND NOT relrowsecurity)
    OR EXISTS(SELECT FROM ONLY public.system_attachment WHERE image_type=p_kind)
    OR (SELECT count(*) FROM (SELECT FROM ONLY public.system_storage LIMIT 10001) s)+size>10000
    OR EXISTS(SELECT FROM ONLY public.system_storage s WHERE s.type=p_kind
      AND lower(btrim(s.name)) IN (SELECT v->>'name' FROM jsonb_array_elements(p_items) a(v)))
    THEN RAISE EXCEPTION 'invalid inventory catalog'; END IF;
  WITH inserted AS (
    INSERT INTO public.system_storage(type,name,region,acl,domain,cname,access_key,is_ssl,status,is_delete,add_time,update_time)
      SELECT p_kind,v->>'name',v->>'region','unknown','','','',0,0,0,p_time,p_time
      FROM jsonb_array_elements(p_items) a(v)
      RETURNING id
  ) SELECT array_agg(id ORDER BY id) INTO ids FROM inserted;
  IF cardinality(ids) IS DISTINCT FROM size THEN RAISE EXCEPTION 'incomplete inventory'; END IF;
  RETURN ids;
END
`;

export const INSTALL_INVENTORY=`
CREATE SCHEMA cinashop_inventory;
REVOKE ALL ON SCHEMA cinashop_inventory FROM PUBLIC;
CREATE FUNCTION cinashop_inventory.append_v1(p_kind integer,p_items jsonb,p_time integer)
RETURNS integer[] LANGUAGE plpgsql STRICT VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$${INVENTORY_BODY}$fn$;
REVOKE ALL ON FUNCTION cinashop_inventory.append_v1(integer,jsonb,integer) FROM PUBLIC;
`;
