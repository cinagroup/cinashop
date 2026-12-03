-- Install after 0207, before enabling first-follow lottery delivery.
BEGIN;
SET LOCAL search_path TO pg_catalog,public,pg_temp;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='15s';

-- The customer-service recipient and account remain on the admitted callback.
-- The lottery is selected once, in the same statement as the inviter's award.
CREATE TABLE public.seckill_qr_first_follow_notice_v1 (
  event_id bigint PRIMARY KEY REFERENCES public.seckill_qr_scan_delivery_v1(event_id) ON DELETE CASCADE,
  site_origin varchar(2048) NOT NULL CHECK (site_origin <> ''),
  subscriber_uid integer NOT NULL CHECK (subscriber_uid > 0),
  lottery_id integer NOT NULL CHECK (lottery_id > 0),
  lottery_name varchar(255),
  lottery_image varchar(255),
  state varchar(12) NOT NULL DEFAULT 'pending',
  attempt uuid,
  provider_code integer,
  available_at bigint NOT NULL DEFAULT 0 CHECK (available_at >= 0),
  CHECK ((
    (state='pending' AND attempt IS NULL AND provider_code IS NULL) OR
    (state IN ('sending','accepted','unknown') AND attempt IS NOT NULL AND provider_code IS NULL) OR
    (state='rejected' AND attempt IS NOT NULL AND provider_code > 0)
  ) IS TRUE)
);
CREATE INDEX seckill_first_follow_pending_v1 ON public.seckill_qr_first_follow_notice_v1(available_at,event_id) WHERE state='pending';
REVOKE ALL ON TABLE public.seckill_qr_first_follow_notice_v1 FROM PUBLIC;
DO $owner_acl$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
    WHERE c.oid='public.seckill_qr_first_follow_notice_v1'::pg_catalog.regclass AND a.grantee<>c.relowner
  ) THEN RAISE EXCEPTION 'unexpected default privilege on seckill first-follow notice'; END IF;
END;
$owner_acl$;
COMMIT;
