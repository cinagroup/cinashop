-- PG16 owner-maintenance candidate. Role, migration of any legacy rows, and
-- coordination with every account-config and ticket writer require target admission.
BEGIN;
SET LOCAL search_path TO pg_catalog,public,pg_temp;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='15s';

CREATE TABLE public.seckill_default_qr_ticket_v1 (
  app_id varchar(64) COLLATE "C" NOT NULL,
  third_type varchar(32) COLLATE "C" NOT NULL,
  third_id integer NOT NULL,
  activity_id integer NOT NULL,
  base_product_id integer NOT NULL,
  owner_type smallint NOT NULL,
  owner_relation_id integer NOT NULL,
  request_time varchar(32) COLLATE "C" NOT NULL,
  request_status varchar(32) COLLATE "C" NOT NULL,
  -- A committed attempt may already have caused a remote effect. Age alone
  -- never authorizes another POST. Reconciliation is an owner operation.
  attempt uuid,
  attempt_at bigint,
  ticket varchar(255) COLLATE "C",
  qrcode_url varchar(255),
  display_url varchar(255),
  provider_ttl integer,
  issued_at bigint,
  expires_at bigint GENERATED ALWAYS AS (issued_at + provider_ttl) STORED,
  created_at bigint,
  PRIMARY KEY(app_id, third_type, third_id),
  UNIQUE(app_id, ticket),
  CHECK (app_id <> '' AND app_id !~ '[[:cntrl:][:space:]]' AND third_id>=0 AND activity_id>0 AND base_product_id>0
    AND ((owner_type=0 AND owner_relation_id=0) OR (owner_type IN (1,2) AND owner_relation_id>0))),
  CHECK (third_type='seckill-' || activity_id::text || '-' || third_id::text || '-' || request_time || '-' || request_status
    AND request_time !~ '[-[:cntrl:]]' AND request_status !~ '[-[:cntrl:]]'),
  CHECK ((attempt IS NULL AND attempt_at IS NULL) OR
    (attempt IS NOT NULL AND attempt_at IS NOT NULL AND attempt_at>0)),
  CHECK ((ticket IS NULL AND qrcode_url IS NULL AND display_url IS NULL AND provider_ttl IS NULL AND issued_at IS NULL AND created_at IS NULL)
    OR (ticket IS NOT NULL AND ticket<>'' AND qrcode_url IS NOT NULL AND display_url IS NOT NULL
      AND provider_ttl IS NOT NULL AND provider_ttl BETWEEN 1 AND 2592000 AND issued_at IS NOT NULL
      AND created_at IS NOT NULL AND created_at>0 AND created_at<=issued_at
      AND issued_at<=9007199252148991 AND qrcode_url ~ '^https?://' AND display_url LIKE 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=%'))
);
REVOKE ALL ON TABLE public.seckill_default_qr_ticket_v1 FROM PUBLIC;
-- ALTER DEFAULT PRIVILEGES may have named grantees beyond PUBLIC. Roll back
-- creation if this owner's defaults would expose the new bearer-ticket rows.
DO $owner_acl$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r',c.relowner))) a
    WHERE c.oid='public.seckill_default_qr_ticket_v1'::pg_catalog.regclass AND a.grantee<>c.relowner
  ) THEN
    RAISE EXCEPTION 'unexpected default privilege on seckill QR ticket registry';
  END IF;
END;
$owner_acl$;
COMMIT;
