// Installed atomically by a dedicated NOLOGIN owner. The table-level UPDATE
// grants allow the barrier against concurrent inserts into the old composite key.
export const FINISH_MANUAL_RETRY = `
DECLARE
  n integer;
  total integer;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed'
    OR current_setting('session_replication_role')<>'origin'
    OR p_kind NOT IN (7,9,10) OR p_id<=0 OR cardinality(p_orders) NOT BETWEEN 1 AND 10
    OR abs(extract(epoch FROM clock_timestamp())-p_now)>15
    OR (SELECT count(*) FROM pg_locks WHERE pid=pg_backend_pid() AND granted
      AND mode='ShareRowExclusiveLock' AND relation IN ('public.system_admin'::regclass,'public.system_role'::regclass))<>2
    THEN RAISE EXCEPTION 'invalid recovery transaction'; END IF;
  LOCK TABLE ONLY public.queue_list, ONLY public.queue_auxiliary IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  IF (SELECT count(*) FROM pg_class WHERE oid IN ('public.queue_list'::regclass,'public.queue_auxiliary'::regclass)
      AND relkind='r' AND relpersistence='p' AND NOT relispartition AND NOT relhassubclass
      AND NOT relrowsecurity AND NOT relhasrules AND NOT relhastriggers)<>2
    THEN RAISE EXCEPTION 'invalid recovery tables'; END IF;
  SELECT total_num INTO total FROM ONLY public.queue_list
    WHERE id=p_id AND type=p_kind AND status=3 AND source='admin' AND is_del=0
      AND xmin::text=p_version AND surplus_num=cardinality(p_orders)
      AND greatest(first_time,again_time,finish_time,add_time)<=p_now;
  IF total IS NULL OR total NOT BETWEEN 1 AND 1000
    OR (SELECT count(*) FROM ONLY public.queue_list WHERE id=p_id)<>1
    OR (SELECT count(*) FROM ONLY public.queue_auxiliary WHERE binding_id=p_id)<>total
    OR (SELECT count(DISTINCT relation_id) FROM ONLY public.queue_auxiliary
        WHERE binding_id=p_id AND type=p_kind-4 AND status IN (0,1,2) AND relation_id>0)<>total
    OR (SELECT array_agg(relation_id ORDER BY relation_id) FROM ONLY public.queue_auxiliary
        WHERE binding_id=p_id AND status IN (0,2)) IS DISTINCT FROM p_orders
    OR (SELECT string_agg(id::text||':'||xmin::text,',' ORDER BY id)
        FROM ONLY public.queue_auxiliary WHERE binding_id=p_id) IS DISTINCT FROM p_lines
    OR (SELECT count(*) FROM ONLY public.store_order WHERE id=ANY(p_orders) AND paid=1 AND status=1
        AND ((p_kind=7 AND product_type=0 AND delivery_type='express' AND delivery_id<>'' AND delivery_code<>'' AND delivery_uid=0)
          OR (p_kind=9 AND product_type=0 AND delivery_type='send' AND delivery_uid>0 AND delivery_id<>'' AND verify_code~'^[0-9]{12}$')
          OR (p_kind=10 AND product_type IN (2,3) AND delivery_type='fictitious' AND fictitious_content<>'' AND delivery_uid=0))
        AND supplier_id=0
        AND store_id=0 AND mer_id=0 AND pid=0 AND is_del=0 AND is_system_del=0)<>cardinality(p_orders)
    THEN RETURN false; END IF;
  UPDATE ONLY public.queue_auxiliary SET status=1,update_time=p_now
    WHERE binding_id=p_id AND type=p_kind-4 AND status IN (0,2) AND relation_id=ANY(p_orders);
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>cardinality(p_orders) THEN RAISE EXCEPTION 'incomplete queue items'; END IF;
  UPDATE ONLY public.queue_list SET status=2,again_time=p_now,finish_time=p_now,surplus_num=0
    WHERE id=p_id AND type=p_kind AND status=3 AND source='admin' AND is_del=0;
  IF NOT FOUND THEN RAISE EXCEPTION 'incomplete queue header'; END IF;
  RETURN true;
END
`;

export const INSTALL_MANUAL_RETRY=`
CREATE SCHEMA cinashop_manual_retry;
REVOKE ALL ON SCHEMA cinashop_manual_retry FROM PUBLIC;
CREATE FUNCTION cinashop_manual_retry.finish_v2(p_id integer,p_kind integer,p_version text,p_lines text,p_orders integer[],p_now integer)
RETURNS boolean LANGUAGE plpgsql STRICT VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$${FINISH_MANUAL_RETRY}$fn$;
REVOKE ALL ON FUNCTION cinashop_manual_retry.finish_v2(integer,integer,text,text,integer[],integer) FROM PUBLIC;
`;
