-- PG16 owner maintenance after the temporary-ticket registry (0206).
-- Configure the callback only after verifying the target identities and ACLs.
BEGIN;
SET LOCAL search_path TO pg_catalog,public,pg_temp;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='15s';

-- PHP renews the ticket on the same QR row and keeps its accumulated scan count.
ALTER TABLE ONLY public.seckill_default_qr_ticket_v1
  ADD COLUMN scan_count bigint NOT NULL DEFAULT 0 CHECK (scan_count >= 0);

CREATE TABLE public.seckill_qr_scan_delivery_v1 (
  event_id bigint PRIMARY KEY REFERENCES public.wechat_callback_event(id) ON DELETE CASCADE,
  issued_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  state varchar(12) NOT NULL DEFAULT 'pending',
  attempt uuid,
  provider_code integer,
  available_at bigint NOT NULL DEFAULT 0,
  CHECK (event_id > 0 AND issued_at > 0 AND expires_at >= issued_at AND available_at >= 0),
  CHECK ((
    (state IN ('pending','skipped') AND attempt IS NULL AND provider_code IS NULL) OR
    (state IN ('sending','accepted','unknown') AND attempt IS NOT NULL AND provider_code IS NULL) OR
    (state='rejected' AND attempt IS NOT NULL AND provider_code IS NOT NULL AND provider_code<>0)
  ) IS TRUE)
);
CREATE INDEX seckill_qr_scan_pending_v1 ON public.seckill_qr_scan_delivery_v1(available_at,event_id) WHERE state='pending';
REVOKE ALL ON TABLE public.seckill_qr_scan_delivery_v1 FROM PUBLIC;
DO $owner_acl$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
    WHERE c.oid='public.seckill_qr_scan_delivery_v1'::pg_catalog.regclass AND a.grantee<>c.relowner
  ) THEN RAISE EXCEPTION 'unexpected default privilege on seckill QR scan delivery'; END IF;
END;
$owner_acl$;
COMMIT;
