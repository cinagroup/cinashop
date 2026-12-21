// Optional extension to the manual retry schema. Install in one transaction.
// Do not attach a legacy task to an already existing or external shipment.
export const LINK_WAYBILL = `
DECLARE
  total integer;
  n integer;
  stamp integer := floor(extract(epoch from clock_timestamp()));
BEGIN
  IF current_setting('transaction_isolation')<>'read committed'
    OR current_setting('session_replication_role')<>'origin'
    OR cardinality(p_seals)<>cardinality(p_jobs) OR p_queue<=0 OR p_actor<=0 OR cardinality(p_jobs) NOT BETWEEN 1 AND 10
    OR (SELECT count(*) FROM pg_locks WHERE pid=pg_backend_pid() AND granted
      AND mode='ShareRowExclusiveLock' AND relation IN ('public.system_admin'::regclass,'public.system_role'::regclass))<>2
    THEN RAISE EXCEPTION 'invalid waybill transaction'; END IF;
  LOCK TABLE ONLY public.queue_list, ONLY public.queue_auxiliary IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  SELECT total_num INTO total FROM ONLY public.queue_list
    WHERE id=p_queue AND type=8 AND source='admin' AND is_del=0 AND status=3 AND xmin::text=p_version
      AND surplus_num=cardinality(p_jobs) AND greatest(first_time,again_time,finish_time,add_time)<=stamp;
  IF total IS NULL OR total NOT BETWEEN 1 AND 1000
    OR (SELECT count(*) FROM ONLY public.queue_list WHERE id=p_queue)<>1
    OR (SELECT count(*) FROM ONLY public.queue_auxiliary WHERE binding_id=p_queue)<>total
    OR (SELECT count(DISTINCT relation_id) FROM ONLY public.queue_auxiliary
        WHERE binding_id=p_queue AND type=4 AND status IN (0,1,2) AND relation_id>0)<>total
    OR (SELECT count(*) FROM ONLY public.queue_auxiliary WHERE binding_id=p_queue AND status IN (0,2))<>cardinality(p_jobs)
    OR (SELECT string_agg(id::text||':'||xmin::text,',' ORDER BY id)
        FROM ONLY public.queue_auxiliary WHERE binding_id=p_queue) IS DISTINCT FROM p_lines
    OR EXISTS (SELECT FROM cinashop_manual_retry.waybill WHERE queue_id=p_queue AND terminal IS NULL)
    THEN RETURN false; END IF;
  INSERT INTO cinashop_manual_retry.waybill(queue_id,line_id,order_id,job_id,actor_id,request_id,job_key,seal)
    SELECT p_queue,a.id,a.relation_id,j.id,p_actor,p_key,j.request_key::uuid,p_seals[array_position(p_jobs,j.id)]
      FROM ONLY public.queue_auxiliary a JOIN ONLY public.order_waybill_job j ON j.order_id=a.relation_id
      JOIN ONLY public.store_order o ON o.id=a.relation_id
      WHERE a.binding_id=p_queue AND a.type=4 AND a.status IN (0,2) AND j.id=ANY(p_jobs)
        AND j.event_key='order.waybill:queue8:'||j.request_key AND j.xmin::text=(pg_current_xact_id()::text::numeric % 4294967296)::text AND j.status='PENDING' AND j.attempt_count=0
        AND j.actor_type='admin' AND j.actor_id=p_actor AND j.supplier_id=0 AND j.store_id=0
        AND j.root_order_id=o.id AND j.order_no=o.order_id AND j.fulfillment_mode='whole'
        AND o.paid=1 AND o.status=0 AND o.pid=0 AND o.product_type=0 AND o.shipping_type=1
        AND o.is_del=0 AND o.is_system_del=0 AND o.mer_id=0 AND o.store_id=0 AND o.supplier_id=0;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>cardinality(p_jobs) THEN RAISE EXCEPTION 'incomplete job binding'; END IF;
  UPDATE ONLY public.queue_auxiliary SET status=0,update_time=stamp WHERE binding_id=p_queue AND type=4 AND status IN (0,2);
  UPDATE ONLY public.queue_list SET status=1,again_time=stamp,finish_time=0
    WHERE id=p_queue AND type=8 AND status=3 AND is_del=0;
  IF NOT FOUND THEN RAISE EXCEPTION 'missing queue header'; END IF;
  RETURN true;
END
`;

// Job finalization and queue progress commit together. UNKNOWN and DEAD
// require operator reconciliation. Neither can be treated as a new attempt.
export const SETTLE_WAYBILL = `
DECLARE
  link cinashop_manual_retry.waybill%ROWTYPE;
  stamp integer := floor(extract(epoch from clock_timestamp()));
  left_count integer;
  running integer;
BEGIN
  IF TG_RELID<>'public.order_waybill_job'::regclass OR TG_OP<>'UPDATE' OR TG_WHEN<>'AFTER'
    THEN RAISE EXCEPTION 'invalid waybill source'; END IF;
  IF NEW.status NOT IN ('SENT','CLOSED') OR NEW.status=OLD.status THEN RETURN NEW; END IF;
  SELECT * INTO link FROM cinashop_manual_retry.waybill WHERE job_id=NEW.id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF link.terminal IS NOT NULL OR NEW.request_key<>link.job_key::text OR NEW.actor_id<>link.actor_id
    OR NEW.order_id<>link.order_id OR NEW.root_order_id<>link.order_id OR NEW.supplier_id<>0 OR NEW.store_id<>0
    OR NEW.actor_type<>'admin' OR NEW.fulfillment_mode<>'whole'
    OR (NEW.status='SENT' AND (NEW.fulfilled_order_id<>link.order_id OR NEW.remaining_order_id<>0
      OR NEW.tracking_number='' OR NOT EXISTS (SELECT FROM ONLY public.store_order o
        WHERE o.id=link.order_id AND o.order_id=NEW.order_no AND o.paid=1 AND o.status IN (1,2,3)
          AND o.delivery_type='express' AND o.delivery_id=NEW.tracking_number AND o.delivery_code=NEW.carrier_code
          AND o.is_stock_up=1 AND o.store_id=0 AND o.supplier_id=0 AND o.mer_id=0 AND o.pid=0)))
    THEN RAISE EXCEPTION 'waybill receipt mismatch'; END IF;
  SELECT surplus_num INTO left_count FROM ONLY public.queue_list WHERE id=link.queue_id AND status=1
    AND type=8 AND source='admin' AND is_del=0 FOR UPDATE;
  IF NOT FOUND OR left_count<1 OR (SELECT count(*) FROM ONLY public.queue_list WHERE id=link.queue_id)<>1
    THEN RAISE EXCEPTION 'ambiguous queue'; END IF;
  UPDATE cinashop_manual_retry.waybill SET terminal=NEW.status WHERE job_id=NEW.id AND terminal IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'duplicate terminal'; END IF;
  UPDATE ONLY public.queue_auxiliary SET status=CASE WHEN NEW.status='SENT' THEN 1 ELSE 2 END,update_time=stamp
    WHERE id=link.line_id AND binding_id=link.queue_id AND type=4 AND relation_id=link.order_id AND status=0;
  IF NOT FOUND THEN RAISE EXCEPTION 'missing active queue item'; END IF;
  IF NEW.status='SENT' THEN left_count:=left_count-1; END IF;
  SELECT count(*) INTO running FROM cinashop_manual_retry.waybill WHERE queue_id=link.queue_id AND terminal IS NULL;
  IF (SELECT count(*) FROM ONLY public.queue_auxiliary WHERE binding_id=link.queue_id AND status<>1)<>left_count
    OR (SELECT count(*) FROM ONLY public.queue_auxiliary WHERE binding_id=link.queue_id AND status=0)<>running
    THEN RAISE EXCEPTION 'queue progress mismatch'; END IF;
  UPDATE ONLY public.queue_list SET surplus_num=left_count,
    finish_time=CASE WHEN running>0 THEN 0 ELSE stamp END,
    status=CASE WHEN running>0 THEN 1 WHEN left_count=0 THEN 2 ELSE 3 END
    WHERE id=link.queue_id AND status=1 AND type=8;
  IF NOT FOUND THEN RAISE EXCEPTION 'queue progress lost'; END IF;
  RETURN NEW;
END
`;

export const INSTALL_QUEUE_WAYBILL=`
CREATE TABLE cinashop_manual_retry.waybill(
  queue_id integer NOT NULL, line_id integer NOT NULL, order_id integer NOT NULL,
  job_id integer PRIMARY KEY, actor_id integer NOT NULL, request_id uuid NOT NULL,
  job_key uuid NOT NULL UNIQUE, seal text NOT NULL CHECK(seal~'^[a-f0-9]{64}$'), terminal text CHECK(terminal IN ('SENT','CLOSED')),
  UNIQUE(request_id,order_id)
);
CREATE UNIQUE INDEX active_waybill_line ON cinashop_manual_retry.waybill(line_id) WHERE terminal IS NULL;
CREATE INDEX waybill_progress ON cinashop_manual_retry.waybill(queue_id,terminal);
REVOKE ALL ON cinashop_manual_retry.waybill FROM PUBLIC;
CREATE FUNCTION cinashop_manual_retry.link_v1(p_queue integer,p_actor integer,p_key uuid,p_version text,p_lines text,p_jobs integer[],p_seals text[])
RETURNS boolean LANGUAGE plpgsql STRICT VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$${LINK_WAYBILL}$fn$;
REVOKE ALL ON FUNCTION cinashop_manual_retry.link_v1(integer,integer,uuid,text,text,integer[],text[]) FROM PUBLIC;
CREATE FUNCTION cinashop_manual_retry.settle_v1() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$${SETTLE_WAYBILL}$fn$;
REVOKE ALL ON FUNCTION cinashop_manual_retry.settle_v1() FROM PUBLIC;
`;

export const ATTACH_QUEUE_WAYBILL=`
CREATE TRIGGER cinashop_settle_waybill AFTER UPDATE OF status ON public.order_waybill_job
FOR EACH ROW EXECUTE FUNCTION cinashop_manual_retry.settle_v1();
`;
