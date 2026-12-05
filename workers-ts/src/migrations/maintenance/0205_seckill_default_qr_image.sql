-- Explicit PG16 owner-maintenance candidate only; not bootstrap/HTTP DDL.
-- No PUBLIC or runtime privileges granted. Target OIDs, immutable attachment
-- module-7 metadata, R2 scopes, role and all-writer checks are still required.
-- The PHP generated filename is a lookup identity, not a target R2 object key.
BEGIN;
SET LOCAL search_path TO pg_catalog,public,pg_temp;
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '15s';

CREATE TABLE public.seckill_default_qr_image_v1 (
  activity_id integer PRIMARY KEY,
  base_product_id integer NOT NULL,
  owner_type smallint NOT NULL,
  owner_relation_id integer NOT NULL,
  winner_uid integer NOT NULL,
  winner_time varchar(256) NOT NULL,
  winner_status varchar(256) NOT NULL,
  ssl boolean NOT NULL,
  site_origin varchar(255) NOT NULL,
  destination varchar(2048) NOT NULL,
  legacy_name varchar(100) NOT NULL UNIQUE,
  object_key varchar(100) NOT NULL UNIQUE,
  attachment_id integer NOT NULL UNIQUE REFERENCES public.system_attachment(att_id) ON DELETE RESTRICT,
  sha256 varchar(64) NOT NULL,
  byte_length integer NOT NULL,
  created_at integer NOT NULL,
  CONSTRAINT sdqiv1_identity_ck CHECK (activity_id>0 AND base_product_id>0 AND winner_uid>=0 AND created_at>0 AND attachment_id>0
    AND ((owner_type=0 AND owner_relation_id=0) OR (owner_type IN (1,2) AND owner_relation_id>0))),
  CONSTRAINT sdqiv1_filename_ck CHECK (legacy_name=activity_id::text || '_product_seckill_detail_wap.jpg'
    AND object_key ~ ('^attachments/seckill-qr/' || activity_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png$')),
  CONSTRAINT sdqiv1_image_ck CHECK (sha256 ~ '^[0-9a-f]{64}$' AND byte_length BETWEEN 8 AND 131072
    AND site_origin LIKE 'https://%' AND destination LIKE 'http%://%')
);
REVOKE ALL ON TABLE public.seckill_default_qr_image_v1 FROM PUBLIC;

-- Deliberately no unproved replacement/cleanup authority. PHP's source
-- previous-day poster cleanup may delete these logical winners; target
-- retention and safe cross-storage cleanup need their own installation.
CREATE FUNCTION public.seckill_default_qr_image_immutable_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $sdqiv1$
BEGIN
  RAISE EXCEPTION 'Seckill QR image winner is immutable' USING ERRCODE='42501';
END;
$sdqiv1$;
REVOKE ALL ON FUNCTION public.seckill_default_qr_image_immutable_v1() FROM PUBLIC;
CREATE TRIGGER sdqiv1_rows BEFORE UPDATE OR DELETE ON public.seckill_default_qr_image_v1
FOR EACH ROW EXECUTE FUNCTION public.seckill_default_qr_image_immutable_v1();
CREATE TRIGGER sdqiv1_truncate BEFORE TRUNCATE ON public.seckill_default_qr_image_v1
FOR EACH STATEMENT EXECUTE FUNCTION public.seckill_default_qr_image_immutable_v1();
COMMIT;
