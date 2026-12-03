-- PG16 owner-maintenance candidate. After target role review the draw/official
-- callback role needs SELECT, INSERT, UPDATE on this table. No public access,
-- DDL or deletion is required by the Worker. One generation per account/member.
BEGIN;
SET LOCAL search_path TO pg_catalog,public,pg_temp;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='15s';
CREATE TABLE public.lottery_invitation_qr_v1 (
  app_id varchar(64) COLLATE "C" NOT NULL CHECK (app_id <> '' AND app_id !~ '[[:cntrl:][:space:]]'),
  uid integer NOT NULL CHECK (uid > 0),
  credential_stamp char(64) NOT NULL CHECK (credential_stamp ~ '^[a-f0-9]{64}$'),
  generation uuid NOT NULL UNIQUE,
  reserved_at bigint NOT NULL CHECK (reserved_at > 0),
  ticket varchar(255) COLLATE "C",
  issued_at bigint,
  provider_ttl integer,
  scans bigint NOT NULL DEFAULT 0 CHECK (scans >= 0),
  PRIMARY KEY(app_id,uid),
  UNIQUE(app_id,ticket),
  CHECK ((ticket IS NULL AND issued_at IS NULL AND provider_ttl IS NULL) OR
         (ticket IS NOT NULL AND ticket <> '' AND issued_at IS NOT NULL AND issued_at >= reserved_at
          AND provider_ttl IS NOT NULL AND provider_ttl BETWEEN 1 AND 2592000))
);
REVOKE ALL ON public.lottery_invitation_qr_v1 FROM PUBLIC;
DO $owner_acl$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
    WHERE c.oid='public.lottery_invitation_qr_v1'::pg_catalog.regclass AND a.grantee<>c.relowner
  ) THEN RAISE EXCEPTION 'unexpected default privilege on lottery invitation QR'; END IF;
END;
$owner_acl$;
COMMIT;
