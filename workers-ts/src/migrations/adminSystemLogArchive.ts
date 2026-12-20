/** Optional maintenance installation, executed atomically as a dedicated
 * NOLOGIN owner. Never grant DELETE on the active log to the HTTP role. */
export const SYSTEM_LOG_ARCHIVE_BODY=`
DECLARE
  prior cinashop_log_archive.batch%ROWTYPE;
  candidates integer[];
  changed integer;
  boundary integer := floor(extract(epoch FROM statement_timestamp()))::integer - 7776000;
  receipt integer;
  remaining boolean;
  fingerprint bytea;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed'
    OR current_setting('session_replication_role') <> 'origin'
    OR NOT EXISTS (SELECT FROM ONLY public.system_admin
      WHERE id=p_actor AND admin_type=1 AND relation_id=0 AND division_id=0
        AND level=p_level AND level BETWEEN 0 AND 9 AND status=1 AND is_del=0)
    THEN RAISE EXCEPTION 'invalid archive scope'; END IF;
  LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  IF NOT EXISTS (SELECT FROM pg_class WHERE oid='public.system_log'::regclass
      AND relkind='r' AND relpersistence='p' AND NOT relispartition AND NOT relhassubclass
      AND NOT relrowsecurity AND NOT relforcerowsecurity AND NOT relhasrules)
    OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.system_log'::regclass)
    OR EXISTS (SELECT FROM pg_constraint WHERE confrelid='public.system_log'::regclass)
    OR NOT EXISTS (SELECT FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=i.indkey[0]
      WHERE i.indrelid='public.system_log'::regclass AND i.indisprimary AND i.indisvalid AND i.indisready
      AND i.indimmediate AND i.indnkeyatts=1 AND a.attname='id')
    THEN RAISE EXCEPTION 'invalid log storage'; END IF;

  SELECT * INTO prior FROM cinashop_log_archive.batch WHERE request_id=p_key;
  IF FOUND THEN
    IF prior.actor<>p_actor OR prior.actor_level<>p_level THEN RETURN NULL; END IF;
    SELECT count(*),sha256(convert_to(coalesce(jsonb_agg(original ORDER BY log_id),'[]'::jsonb)::text,'UTF8'))
      INTO changed,fingerprint FROM cinashop_log_archive.entry WHERE request_id=p_key;
    IF changed<>prior.cleared OR fingerprint IS DISTINCT FROM prior.fingerprint
      OR EXISTS (SELECT FROM cinashop_log_archive.entry e JOIN public.system_log l ON l.id=e.log_id
        WHERE e.request_id=p_key)
      OR NOT EXISTS (SELECT FROM public.system_log l WHERE l.id=prior.receipt_id AND to_jsonb(l)=prior.receipt)
      THEN RAISE EXCEPTION 'inconsistent archive'; END IF;
    RETURN jsonb_build_object('cleared',prior.cleared,'more',prior.more,'replayed',true);
  END IF;

  -- One lookahead row reports more work. Never consume a second batch on retry.
  -- Worker replay records have a native action and/or distinct operation type.
  SELECT ARRAY(SELECT l.id FROM ONLY public.system_log l JOIN ONLY public.system_admin a ON a.id=l.admin_id
    WHERE l.store_id=0 AND l.merchant_id=0 AND l.id>0 AND l.type='admin' AND l.action=''
      AND l.add_time>0 AND l.add_time<boundary
      AND a.admin_type=1 AND a.relation_id=0 AND a.division_id=0 AND a.level BETWEEN p_level AND 9
    ORDER BY l.add_time,l.id LIMIT 201) INTO candidates;
  remaining := cardinality(candidates)>200;
  candidates := candidates[1:200];
  SELECT sha256(convert_to(coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.id),'[]'::jsonb)::text,'UTF8'))
    INTO fingerprint FROM ONLY public.system_log l WHERE l.id=ANY(candidates);
  WITH moved AS (
    DELETE FROM ONLY public.system_log AS l WHERE l.id=ANY(candidates)
      AND l.type='admin' AND l.action='' AND l.store_id=0 AND l.merchant_id=0 AND l.add_time<boundary
    RETURNING l.id,to_jsonb(l) AS original
  )
  INSERT INTO cinashop_log_archive.entry(log_id,request_id,original)
    SELECT id,p_key,original FROM moved;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed<>cardinality(candidates) OR EXISTS (SELECT FROM public.system_log WHERE id=ANY(candidates))
    THEN RAISE EXCEPTION 'archive count mismatch'; END IF;
  INSERT INTO public.system_log(admin_id,admin_name,path,page,method,action,ip,type,add_time,store_id,merchant_id)
    VALUES(p_actor,'','/system/refresh_cache/log','归档旧平台操作日志','GET',
      p_key::text||':'||changed||':'||boundary,'','legacy_log_archive',boundary+7776000,0,0)
    RETURNING id INTO receipt;
  INSERT INTO cinashop_log_archive.batch(request_id,actor,actor_level,cutoff,cleared,more,receipt_id,receipt,fingerprint)
    SELECT p_key,p_actor,p_level,boundary,changed,remaining,id,to_jsonb(l),fingerprint FROM public.system_log l WHERE id=receipt;
  IF NOT FOUND THEN RAISE EXCEPTION 'archive audit missing'; END IF;
  RETURN jsonb_build_object('cleared',changed,'more',remaining,'replayed',false);
END
`;

export const ADMIN_SYSTEM_LOG_ARCHIVE_SQL=`
CREATE SCHEMA cinashop_log_archive;
REVOKE ALL ON SCHEMA cinashop_log_archive FROM PUBLIC;
CREATE TABLE cinashop_log_archive.entry(
  log_id integer PRIMARY KEY CHECK(log_id>0),
  request_id uuid NOT NULL,
  original jsonb NOT NULL CHECK(original->>'id'=log_id::text AND original->>'type'='admin' AND original->>'action'='')
);
CREATE INDEX log_archive_request ON cinashop_log_archive.entry(request_id);
CREATE TABLE cinashop_log_archive.batch(
  request_id uuid PRIMARY KEY,
  actor integer NOT NULL CHECK(actor>0),
  actor_level integer NOT NULL CHECK(actor_level BETWEEN 0 AND 9),
  cutoff integer NOT NULL CHECK(cutoff>0),
  cleared integer NOT NULL CHECK(cleared BETWEEN 0 AND 200),
  more boolean NOT NULL CHECK(NOT more OR cleared=200),
  receipt_id integer NOT NULL UNIQUE CHECK(receipt_id>0),
  receipt jsonb NOT NULL,
  fingerprint bytea NOT NULL CHECK(octet_length(fingerprint)=32)
);
REVOKE ALL ON ALL TABLES IN SCHEMA cinashop_log_archive FROM PUBLIC;
CREATE FUNCTION cinashop_log_archive.clear_v1(p_key uuid,p_actor integer,p_level integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE STRICT SECURITY DEFINER SET search_path=pg_catalog,pg_temp
AS $archive$${SYSTEM_LOG_ARCHIVE_BODY}$archive$;
REVOKE ALL ON FUNCTION cinashop_log_archive.clear_v1(uuid,integer,integer) FROM PUBLIC;
`;
