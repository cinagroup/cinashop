/**
 * Optional, independent maintenance installation. Never install from HTTP.
 * The order and refund schemas must remain unchanged (including triggers).
 * Finance supplies a short-lived, exact approval after external reconciliation.
 */
export const RECHARGE_IDENTITY_BODY=`
 SELECT NOT EXISTS (SELECT FROM cinashop_recharge.approval
   WHERE completed IS NOT NULL AND (recharge_id=p_id OR order_no=p_no))
`;

export const RECHARGE_DELETE_BODY=`
DECLARE
  permit cinashop_recharge.approval%ROWTYPE;
  target public.user_recharge%ROWTYPE;
  version text;
  removed jsonb;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed'
    OR current_setting('session_replication_role')<>'origin' THEN RETURN 'unavailable'; END IF;
  SELECT * INTO permit FROM cinashop_recharge.approval
    WHERE id=p_key AND actor=p_actor AND recharge_id=p_id AND order_no=p_no FOR UPDATE NOWAIT;
  IF NOT FOUND OR permit.no_payment_initiated IS NOT TRUE
    OR permit.proof IS NULL OR permit.proof !~ '^[a-f0-9]{64}$'
    OR permit.original->>'id' IS DISTINCT FROM p_id::text OR permit.original->>'order_id' IS DISTINCT FROM p_no
    OR permit.original->>'uid' IS DISTINCT FROM p_uid::text
    OR permit.original->>'price' IS DISTINCT FROM p_price
    OR permit.original->>'give_price' IS DISTINCT FROM p_gift
    OR permit.original->>'add_time' IS DISTINCT FROM p_created::text
    OR permit.original->>'recharge_type' IS DISTINCT FROM p_channel THEN RETURN 'stale'; END IF;
  IF permit.completed IS NOT NULL THEN
    IF EXISTS(SELECT FROM public.user_recharge WHERE id=p_id OR order_id=p_no) THEN RETURN 'stale'; END IF;
    RETURN 'replay';
  END IF;
  IF permit.issued IS NULL OR permit.expires IS NULL OR NOT isfinite(permit.issued)
    OR permit.expires>permit.issued+interval '15 minutes'
    OR permit.issued>clock_timestamp() OR permit.expires<=clock_timestamp() THEN RETURN 'stale'; END IF;

  -- Payment admission and settlement also lock the physical recharge row.
  SELECT * INTO target FROM ONLY public.user_recharge WHERE id=p_id FOR UPDATE NOWAIT;
  IF NOT FOUND OR target.order_id IS DISTINCT FROM p_no OR to_jsonb(target)<>permit.original
    OR target.uid<=0 OR target.store_id<>0 OR target.staff_id<>0 OR target.paid<>0 OR target.pay_time<>0
    OR target.refund_price<>0 OR target.price<=0 OR target.give_price<0
    OR target.recharge_type NOT IN ('routine','weixin','weixinh5','alipay')
    OR target.trade_no<>'' OR target.auth_code<>'' OR target.add_time<=0
    OR target.add_time>extract(epoch FROM permit.issued) THEN RETURN 'stale'; END IF;
  SELECT xmin::text INTO version FROM ONLY public.user_recharge WHERE id=p_id;
  IF version IS DISTINCT FROM permit.source_xmin THEN RETURN 'stale'; END IF;

  -- Lock out changes to independent evidence producers, without waiting for
  -- an in-flight transaction. No provider I/O occurs in the transaction.
  LOCK TABLE ONLY public.payment_callback_event, ONLY public.payment_reconciliation_case,
    ONLY public.routine_payment_attempt, ONLY public.routine_original_payment_evidence,
    ONLY public.native_app_payment_evidence, ONLY public.recharge_refund_operation,
    ONLY public.user_bill, ONLY public.user_money, ONLY public.capital_flow,
    ONLY public.store_order, ONLY public.other_order, ONLY public.store_order_outbox,
    ONLY public.order_notification_delivery IN SHARE MODE NOWAIT;
  IF (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN
      ('user_recharge','payment_callback_event','payment_reconciliation_case','routine_payment_attempt',
       'routine_original_payment_evidence','native_app_payment_evidence','recharge_refund_operation',
       'user_bill','user_money','capital_flow','store_order','other_order','store_order_outbox','order_notification_delivery')
      AND relkind='r' AND relpersistence='p' AND NOT relispartition AND NOT relhassubclass
      AND NOT relrowsecurity AND NOT relforcerowsecurity AND NOT relhasrules)<>14
    OR EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.user_recharge'::regclass)
    OR EXISTS(SELECT FROM pg_attribute WHERE attrelid='public.user_recharge'::regclass
      AND attname IN ('store_id','staff_id','paid','pay_time','refund_price','trade_no','auth_code') AND NOT attnotnull)
    OR NOT EXISTS(SELECT FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=i.indkey[0]
      WHERE i.indrelid='public.user_recharge'::regclass AND i.indisprimary AND i.indisvalid AND i.indisready
      AND i.indimmediate AND i.indnkeyatts=1 AND a.attname='id')
    OR EXISTS(SELECT FROM pg_constraint WHERE confrelid='public.user_recharge'::regclass)
    OR NOT EXISTS(SELECT FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=i.indkey[0]
      WHERE i.indrelid='public.user_recharge'::regclass AND i.indisunique AND i.indisvalid AND i.indisready
      AND i.indimmediate AND i.indnkeyatts=1 AND i.indpred IS NULL AND a.attname='order_id')
    THEN RETURN 'unavailable'; END IF;
  IF EXISTS(SELECT FROM public.payment_callback_event WHERE order_no=p_no)
    OR EXISTS(SELECT FROM public.payment_reconciliation_case WHERE order_no=p_no)
    OR EXISTS(SELECT FROM public.routine_payment_attempt WHERE order_no=p_no)
    OR EXISTS(SELECT FROM public.routine_original_payment_evidence WHERE order_no=p_no)
    OR EXISTS(SELECT FROM public.native_app_payment_evidence WHERE order_no=p_no)
    OR EXISTS(SELECT FROM public.recharge_refund_operation WHERE recharge_id=p_id OR order_no=p_no)
    OR EXISTS(SELECT FROM public.store_order WHERE order_id=p_no)
    OR EXISTS(SELECT FROM public.other_order WHERE order_id=p_no)
    OR EXISTS(SELECT FROM public.user_bill WHERE link_id=p_no OR (link_id=p_id::text AND type LIKE '%recharge%'))
    OR EXISTS(SELECT FROM public.user_money WHERE link_id=p_no OR (link_id=p_id::text AND type LIKE '%recharge%'))
    OR EXISTS(SELECT FROM public.capital_flow WHERE order_id=p_no)
    OR EXISTS(SELECT FROM public.store_order_outbox WHERE (aggregate_id=p_id AND aggregate_type='recharge')
      OR event_key IN ('recharge.settled:'||p_id,'recharge.pay.success.notice:'||p_id))
    OR EXISTS(SELECT FROM public.order_notification_delivery WHERE subject_domain='recharge' AND subject_id=p_id)
    THEN RETURN 'stale'; END IF;

  DELETE FROM ONLY public.user_recharge AS r WHERE id=p_id AND order_id=p_no AND paid=0
    AND xmin::text=permit.source_xmin RETURNING to_jsonb(r) INTO removed;
  IF removed IS DISTINCT FROM permit.original OR EXISTS(SELECT FROM public.user_recharge WHERE id=p_id OR order_id=p_no)
    THEN RAISE EXCEPTION 'invalid recharge removal'; END IF;
  UPDATE cinashop_recharge.approval SET completed=clock_timestamp()
    WHERE id=p_key AND completed IS NULL AND expires>clock_timestamp();
  IF NOT FOUND OR NOT EXISTS(SELECT FROM cinashop_recharge.approval WHERE id=p_key
    AND completed IS NOT NULL AND original=removed AND actor=p_actor AND proof=permit.proof)
    THEN RAISE EXCEPTION 'invalid recharge receipt'; END IF;
  RETURN 'deleted';
END
`;

export const ADMIN_RECHARGE_DELETION_SQL=`
CREATE SCHEMA cinashop_recharge;
REVOKE ALL ON SCHEMA cinashop_recharge FROM PUBLIC;
CREATE TABLE cinashop_recharge.approval (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor integer NOT NULL CHECK(actor>0),
  recharge_id integer NOT NULL CHECK(recharge_id>0),
  order_no text NOT NULL CHECK(order_no ~ '^cz[A-Za-z0-9_-]{1,30}$'),
  original jsonb NOT NULL CHECK(jsonb_typeof(original)='object'),
  source_xmin text NOT NULL CHECK(source_xmin ~ '^[0-9]+$'),
  proof text NOT NULL CHECK(proof ~ '^[a-f0-9]{64}$'),
  no_payment_initiated boolean NOT NULL CHECK(no_payment_initiated),
  issued timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires timestamptz NOT NULL,
  completed timestamptz,
  CHECK(isfinite(issued) AND expires>issued AND expires<=issued+interval '15 minutes'),
  CHECK(completed IS NULL OR completed BETWEEN issued AND expires)
);
CREATE UNIQUE INDEX deleted_id ON cinashop_recharge.approval(recharge_id) WHERE completed IS NOT NULL;
CREATE UNIQUE INDEX deleted_no ON cinashop_recharge.approval(order_no) WHERE completed IS NOT NULL;
REVOKE ALL ON cinashop_recharge.approval FROM PUBLIC;
CREATE FUNCTION cinashop_recharge.available_v1(p_id integer,p_no text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp
AS $check$${RECHARGE_IDENTITY_BODY}$check$;
CREATE FUNCTION cinashop_recharge.remove_v1(p_key uuid,p_actor integer,p_id integer,p_no text,
  p_uid integer,p_price text,p_gift text,p_created integer,p_channel text)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp
AS $remove$${RECHARGE_DELETE_BODY}$remove$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cinashop_recharge FROM PUBLIC;
`;
