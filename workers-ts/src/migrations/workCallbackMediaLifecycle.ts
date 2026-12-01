/** Source-only ledger and deliberately unavailable RPC. Not an installer.
 * No request/mark/outcome writer is commissioned; no GRANT is emitted. */
export interface MediaLifecycleBinding {owner:string}
export function renderWelcomeMediaLifecycleCandidate(v:MediaLifecycleBinding):string {
 const owner=v.owner;if(typeof owner!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(owner))throw Error('media_lifecycle_owner_invalid');
 return `
CREATE TABLE public.wcb_welcome_media_request_candidate_v1 (
 request_id uuid PRIMARY KEY, hold_id uuid NOT NULL REFERENCES public.wcb_channel_hold_candidate_v1(hold_id) ON DELETE RESTRICT,
 event_id integer NOT NULL, corp_id varchar(18) NOT NULL, author_hash varchar(64) NOT NULL,
 origin text NOT NULL CHECK(origin IN ('inline','inherited')), source_snapshot_hash varchar(64) NOT NULL,
 attachment_index integer NOT NULL CHECK(attachment_index BETWEEN 0 AND 8),
 attachment_kind text NOT NULL CHECK(attachment_kind IN ('image','video','file','miniprogram')),
 source_ref text NOT NULL CHECK(octet_length(source_ref) BETWEEN 1 AND 16384),
 asset_id text NOT NULL CHECK(octet_length(asset_id) BETWEEN 1 AND 2048), asset_hash varchar(64) NOT NULL,
 credential_generation text NOT NULL CHECK(octet_length(credential_generation) BETWEEN 1 AND 512),
 CHECK(event_id>0 AND corp_id ~ '^[A-Za-z0-9_-]{1,18}$' AND author_hash ~ '^[0-9a-f]{64}$' AND source_snapshot_hash ~ '^[0-9a-f]{64}$' AND asset_hash ~ '^[0-9a-f]{64}$'),
 CHECK(origin<>'inline' OR source_snapshot_hash=author_hash),
 UNIQUE(hold_id,attachment_index,source_snapshot_hash,credential_generation)
);
CREATE TABLE public.wcb_welcome_media_mark_candidate_v1 (
 request_id uuid PRIMARY KEY REFERENCES public.wcb_welcome_media_request_candidate_v1(request_id) ON DELETE RESTRICT,
 mark_id uuid NOT NULL UNIQUE, asset_hash varchar(64) NOT NULL CHECK(asset_hash ~ '^[0-9a-f]{64}$'),
 marked_txid bigint NOT NULL, marked_at bigint NOT NULL CHECK(marked_at>0)
);
CREATE TABLE public.wcb_welcome_media_outcome_candidate_v1 (
 request_id uuid PRIMARY KEY REFERENCES public.wcb_welcome_media_mark_candidate_v1(request_id) ON DELETE RESTRICT,
 outcome text NOT NULL CHECK(outcome IN ('ACK','UNKNOWN')),
 provider_type text, media_id text, created_at bigint, expires_at bigint,
 CHECK((outcome='UNKNOWN' AND provider_type IS NULL AND media_id IS NULL AND created_at IS NULL AND expires_at IS NULL)
  OR (outcome='ACK' AND provider_type IS NOT NULL AND media_id IS NOT NULL AND created_at IS NOT NULL AND expires_at IS NOT NULL AND provider_type IN ('image','video','file') AND media_id ~ '^[A-Za-z0-9_@.-]{1,512}$' AND created_at>0 AND expires_at=created_at+258900))
);
CREATE FUNCTION public.wcb_media_immutable_candidate_v1() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $i$
BEGIN RAISE EXCEPTION 'immutable media evidence' USING ERRCODE='23514'; END $i$;
CREATE TRIGGER wcb_media_request_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_media_request_candidate_v1 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_media_immutable_candidate_v1();
CREATE TRIGGER wcb_media_mark_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_media_mark_candidate_v1 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_media_immutable_candidate_v1();
CREATE TRIGGER wcb_media_outcome_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_media_outcome_candidate_v1 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_media_immutable_candidate_v1();
REVOKE ALL ON public.wcb_welcome_media_request_candidate_v1,public.wcb_welcome_media_mark_candidate_v1,public.wcb_welcome_media_outcome_candidate_v1 FROM PUBLIC;
ALTER TABLE public.wcb_welcome_media_request_candidate_v1 OWNER TO "${owner}";
ALTER TABLE public.wcb_welcome_media_mark_candidate_v1 OWNER TO "${owner}";
ALTER TABLE public.wcb_welcome_media_outcome_candidate_v1 OWNER TO "${owner}";
-- Reuse the existing bound-role/transaction/locked-hold function. As neither
-- asset provenance nor credential generation nor inherited snapshot writer is
-- commissioned, this implementation intentionally creates no ledger entries.
CREATE FUNCTION public.wcb_media_prepare_candidate_v1(p_hold_id uuid,p_index integer) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $p$
DECLARE v jsonb;
BEGIN
 IF p_hold_id IS NULL OR p_index IS NULL OR p_index NOT BETWEEN 0 AND 8 THEN RAISE EXCEPTION 'media request invalid' USING ERRCODE='22023';END IF;
 v:=public.wcb_channel_welcome_material_candidate_v1(p_hold_id);
 IF v->'holdId' IS DISTINCT FROM to_jsonb(p_hold_id::text) OR v->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text) THEN RAISE EXCEPTION 'media source mismatch' USING ERRCODE='23514';END IF;
 RETURN jsonb_build_object('kind','hold','holdId',p_hold_id::text,'attachmentIndex',p_index);
END $p$;
CREATE FUNCTION public.wcb_media_mark_candidate_v1(p_source text,p_hash text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $m$
BEGIN RAISE EXCEPTION 'media source authority not commissioned' USING ERRCODE='55000'; END $m$;
CREATE FUNCTION public.wcb_media_finish_candidate_v1(p_source text,p_mark text,p_outcome text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $f$
BEGIN RAISE EXCEPTION 'media source authority not commissioned' USING ERRCODE='55000'; END $f$;
CREATE FUNCTION public.wcb_channel_welcome_media_observations_candidate_v1(p_hold_id uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $r$
DECLARE v jsonb;
BEGIN
 IF p_hold_id IS NULL THEN RAISE EXCEPTION 'media reference invalid' USING ERRCODE='22023'; END IF;
 v:=public.wcb_channel_welcome_material_candidate_v1(p_hold_id);
 IF v->'holdId' IS DISTINCT FROM to_jsonb(p_hold_id::text) OR v->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text)
 OR jsonb_typeof(v->'corpId') IS DISTINCT FROM 'string' OR jsonb_typeof(v->'eventId') IS DISTINCT FROM 'number'
 THEN RAISE EXCEPTION 'media source mismatch' USING ERRCODE='23514';END IF;
 RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',v->'corpId','eventId',v->'eventId',
 'reason',CASE WHEN v->>'reason'='source_held' THEN 'source_held' ELSE 'media_uncommissioned' END,'authorization','HOLD','requiresTrustedTransactionVerification',true);
END $r$;
REVOKE ALL ON FUNCTION public.wcb_media_immutable_candidate_v1(),public.wcb_media_prepare_candidate_v1(uuid,integer),public.wcb_media_mark_candidate_v1(text,text),public.wcb_media_finish_candidate_v1(text,text,text),public.wcb_channel_welcome_media_observations_candidate_v1(uuid) FROM PUBLIC;
ALTER FUNCTION public.wcb_media_prepare_candidate_v1(uuid,integer) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_media_mark_candidate_v1(text,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_media_finish_candidate_v1(text,text,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_welcome_media_observations_candidate_v1(uuid) OWNER TO "${owner}";
`;
}
