export const CITY_CANCELLATION_LOCK_BODY = `
  LOCK TABLE ONLY public.store_order, ONLY public.store_delivery_order,
    ONLY public.customer_city_delivery_job, ONLY public.customer_city_delivery_attempt,
    ONLY public.customer_city_delivery_binding, ONLY public.city_delivery_callback_event,
    ONLY public.city_delivery_callback_outbox, ONLY public.city_delivery_callback_watermark,
    ONLY public.city_delivery_reconciliation_case, ONLY public.system_store, ONLY public.system_supplier,
    ONLY public.system_config IN SHARE MODE NOWAIT;
`;

// Optional installation by a separate NOLOGIN owner. Grant the runtime
// USAGE, SELECT/INSERT and EXECUTE on lock_sources() only. The owner's locks
// must never require granting UPDATE on customer jobs to the Admin runtime.
export const ADMIN_CITY_CANCELLATION_SQL = `
CREATE SCHEMA cinashop_city_cancel;
REVOKE ALL ON SCHEMA cinashop_city_cancel FROM PUBLIC;
CREATE TABLE cinashop_city_cancel.intent (
  request_id uuid PRIMARY KEY,
  actor integer NOT NULL CHECK(actor>0),
  delivery_id integer NOT NULL UNIQUE REFERENCES public.store_delivery_order(id) ON DELETE RESTRICT,
  provider_order_id varchar(32) NOT NULL UNIQUE CHECK(provider_order_id ~ '^[A-Za-z0-9._:-]+$'),
  delivery_no varchar(255) NOT NULL CHECK(delivery_no<>''),
  job_id bigint NOT NULL UNIQUE CHECK(job_id>0),
  attempt_id bigint NOT NULL UNIQUE CHECK(attempt_id>0),
  order_id integer NOT NULL CHECK(order_id>0),
  root_id integer NOT NULL CHECK(root_id>0),
  uid integer NOT NULL CHECK(uid>0),
  store_id integer NOT NULL CHECK(store_id>=0),
  supplier_id integer NOT NULL CHECK(supplier_id>=0),
  intent_hash text NOT NULL CHECK(intent_hash ~ '^[0-9a-f]{64}$'),
  query_digest text NOT NULL CHECK(query_digest ~ '^[0-9a-f]{64}$'),
  revision text NOT NULL CHECK(revision ~ '^[0-9a-f]{64}$'),
  reason_id integer NOT NULL CHECK(reason_id>0),
  reason_label varchar(120) NOT NULL CHECK(reason_label<>''),
  reason varchar(255) NOT NULL CHECK(reason<>''),
  accepts_actual_fee boolean NOT NULL CHECK(accepts_actual_fee),
  expires_at bigint NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(extract(epoch from committed_at)<expires_at)
);
CREATE TABLE cinashop_city_cancel.receipt (
  request_id uuid PRIMARY KEY REFERENCES cinashop_city_cancel.intent(request_id),
  digest text CHECK(digest ~ '^[0-9a-f]{64}$'),
  fee numeric(8,2) CHECK(fee BETWEEN 0 AND 999999.99),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(digest IS NOT NULL OR fee IS NULL)
);
CREATE TABLE cinashop_city_cancel.observation (
  request_id uuid PRIMARY KEY REFERENCES cinashop_city_cancel.intent(request_id),
  digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
  event_key text NOT NULL CHECK(event_key ~ '^[0-9a-f]{64}$'),
  fee numeric(8,2) CHECK(fee BETWEEN 0 AND 999999.99),
  observed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON ALL TABLES IN SCHEMA cinashop_city_cancel FROM PUBLIC;
CREATE FUNCTION cinashop_city_cancel.lock_sources() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $body$${CITY_CANCELLATION_LOCK_BODY}$body$;
REVOKE ALL ON FUNCTION cinashop_city_cancel.lock_sources() FROM PUBLIC;
`;
