/** Source-only candidate; exact source/credential/role/all-writer dependencies
 * are uncommissioned. This replaces the 216 RPC names; never co-install. */
export interface MediaLedgerBinding {database:string;databaseOid:number;worker:string;workerOid:number;owner:string;ownerOid:number}
export function renderMediaLedgerCandidate(v:MediaLedgerBinding):string {
 const {database:db,worker,owner,databaseOid:dbOid,workerOid,ownerOid}=v;
 if([db,worker,owner].some(x=>typeof x!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(x))||[dbOid,workerOid,ownerOid].some(x=>!Number.isSafeInteger(x)||x<1||x>4294967295)||worker===owner||workerOid===ownerOid)throw Error('media_ledger_binding_invalid');
 return `
CREATE TABLE public.wcb_welcome_media_request_v217 (
 request_id uuid PRIMARY KEY, hold_id uuid NOT NULL REFERENCES public.wcb_channel_hold_candidate_v1(hold_id) ON DELETE RESTRICT,
 attachment_index integer NOT NULL CHECK(attachment_index BETWEEN 0 AND 8), source jsonb NOT NULL,
 asset_hash text NOT NULL CHECK(asset_hash ~ '^[0-9a-f]{64}$'), request_txid bigint NOT NULL, created_at bigint NOT NULL CHECK(created_at>0),
 UNIQUE(hold_id,attachment_index)
);
CREATE TABLE public.wcb_welcome_media_mark_v217 (
 request_id uuid PRIMARY KEY REFERENCES public.wcb_welcome_media_request_v217(request_id) ON DELETE RESTRICT,
 mark_id uuid NOT NULL UNIQUE, mark_txid bigint NOT NULL, asset_hash text NOT NULL CHECK(asset_hash ~ '^[0-9a-f]{64}$'), marked_at bigint NOT NULL CHECK(marked_at>0)
);
CREATE TABLE public.wcb_welcome_media_outcome_v217 (
 request_id uuid PRIMARY KEY REFERENCES public.wcb_welcome_media_mark_v217(request_id) ON DELETE RESTRICT,
 outcome_text text NOT NULL CHECK(octet_length(outcome_text) BETWEEN 1 AND 16384), outcome_hash text NOT NULL CHECK(outcome_hash ~ '^[0-9a-f]{64}$'),
 state text NOT NULL CHECK(state IN ('ACK','UNKNOWN')), media_id text, provider_type text, created_at bigint, expires_at bigint, completed_at bigint NOT NULL CHECK(completed_at>0),
 CHECK((state='UNKNOWN' AND media_id IS NULL AND provider_type IS NULL AND created_at IS NULL AND expires_at IS NULL)
 OR (state='ACK' AND media_id IS NOT NULL AND provider_type IS NOT NULL AND created_at IS NOT NULL AND expires_at IS NOT NULL AND media_id ~ '^[A-Za-z0-9_@.-]{1,512}$' AND provider_type IN ('image','video','file') AND created_at>0 AND expires_at=created_at+258900))
);
CREATE FUNCTION public.wcb_media_immutable_v217() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $immutable$
BEGIN RAISE EXCEPTION 'media evidence immutable' USING ERRCODE='23514';END $immutable$;
CREATE TRIGGER media_request_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_media_request_v217 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_media_immutable_v217();
CREATE TRIGGER media_mark_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_media_mark_v217 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_media_immutable_v217();
CREATE TRIGGER media_outcome_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_media_outcome_v217 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_media_immutable_v217();
REVOKE ALL ON public.wcb_welcome_media_request_v217,public.wcb_welcome_media_mark_v217,public.wcb_welcome_media_outcome_v217 FROM PUBLIC;
ALTER TABLE public.wcb_welcome_media_request_v217 OWNER TO "${owner}";
ALTER TABLE public.wcb_welcome_media_mark_v217 OWNER TO "${owner}";
ALTER TABLE public.wcb_welcome_media_outcome_v217 OWNER TO "${owner}";
CREATE FUNCTION public.wcb_media_profile_v217() RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $profile$
BEGIN
 IF NOT (current_database()='${db}' AND (SELECT oid FROM pg_database WHERE datname=current_database())=${dbOid}::oid AND session_user='${worker}' AND current_user='${owner}'
  AND EXISTS(SELECT 1 FROM pg_roles x WHERE x.oid=${workerOid}::oid AND x.rolname=session_user AND x.rolcanlogin AND NOT(x.rolsuper OR x.rolcreatedb OR x.rolcreaterole OR x.rolinherit OR x.rolreplication OR x.rolbypassrls) AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=x.oid OR roleid=x.oid))
  AND EXISTS(SELECT 1 FROM pg_roles x WHERE x.oid=${ownerOid}::oid AND x.rolname=current_user AND NOT x.rolcanlogin AND NOT(x.rolsuper OR x.rolcreatedb OR x.rolcreaterole OR x.rolinherit OR x.rolreplication OR x.rolbypassrls) AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=x.oid OR roleid=x.oid)))
  OR current_setting('role')<>'none' OR current_setting('server_version_num')::integer/10000<>16 OR current_setting('server_encoding')<>'UTF8'
  OR current_setting('transaction_isolation')<>'read committed' OR current_setting('transaction_read_only')<>'off' OR current_setting('session_replication_role')<>'origin'
  OR (SELECT setting::bigint NOT BETWEEN 1 AND 5000 FROM pg_settings WHERE name='statement_timeout')
  OR (SELECT setting::bigint NOT BETWEEN 1 AND 1000 FROM pg_settings WHERE name='lock_timeout')
  OR (SELECT setting::bigint NOT BETWEEN 1 AND 5000 FROM pg_settings WHERE name='idle_in_transaction_session_timeout')
 THEN RAISE EXCEPTION 'media worker profile invalid' USING ERRCODE='42501'; END IF;
END $profile$;
-- Both fixed dependencies perform source/corp/role checks and obtain the
-- established hold lock chain. Missing authorization remains unavailable.
-- Asset bytes are read and hashed by the trusted fixed worker, not by PG.
CREATE FUNCTION public.wcb_media_source_v217(p_hold uuid,p_index integer,p_hash text,p_request uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $source$
DECLARE a jsonb;c jsonb;
BEGIN
 PERFORM public.wcb_media_profile_v217();
 IF p_hold IS NULL OR p_index IS NULL OR p_index NOT BETWEEN 0 AND 8 OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR p_request IS NULL THEN RAISE EXCEPTION 'media reference invalid' USING ERRCODE='22023';END IF;
 a:=public.wcb_channel_asset_authorization_candidate_v1(p_hold,p_index);
 c:=public.wcb_media_credential_context_candidate_v1(p_hold);
 IF a->>'kind'='unavailable' OR c->>'kind'='unavailable' THEN RETURN NULL;END IF;
 IF jsonb_typeof(a) IS DISTINCT FROM 'object' OR jsonb_typeof(c) IS DISTINCT FROM 'object'
  OR a->'version' IS DISTINCT FROM '1'::jsonb OR c->'version' IS DISTINCT FROM '1'::jsonb
  OR a->'kind' IS DISTINCT FROM to_jsonb('authorized'::text) OR c->'kind' IS DISTINCT FROM to_jsonb('observed'::text)
  OR a->'holdId' IS DISTINCT FROM to_jsonb(p_hold::text) OR c->'holdId' IS DISTINCT FROM to_jsonb(p_hold::text)
  OR a->'attachmentIndex' IS DISTINCT FROM to_jsonb(p_index) OR a->'corpId' IS DISTINCT FROM c->'corpId' OR a->'eventId' IS DISTINCT FROM c->'eventId' OR a->'authorHash' IS DISTINCT FROM c->'authorHash'
  OR a->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text) OR c->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text)
  OR a->'requiresTrustedTransactionVerification' IS DISTINCT FROM 'true'::jsonb OR c->'requiresTrustedTransactionVerification' IS DISTINCT FROM 'true'::jsonb
  OR jsonb_typeof(a->'corpId') IS DISTINCT FROM 'string' OR COALESCE(a->>'corpId','') !~ '^[A-Za-z0-9_-]{1,18}$'
  OR jsonb_typeof(a->'eventId') IS DISTINCT FROM 'number' OR COALESCE(a->>'eventId','') !~ '^[1-9][0-9]{0,9}$'
  OR jsonb_typeof(a->'authorHash') IS DISTINCT FROM 'string' OR COALESCE(a->>'authorHash','') !~ '^[0-9a-f]{64}$'
  OR jsonb_typeof(a->'sourceSnapshotHash') IS DISTINCT FROM 'string' OR COALESCE(a->>'sourceSnapshotHash','') !~ '^[0-9a-f]{64}$'
  OR jsonb_typeof(a->'origin') IS DISTINCT FROM 'string' OR a->>'origin' NOT IN ('inline','inherited')
  OR (a->>'origin'='inline' AND a->'sourceSnapshotHash' IS DISTINCT FROM a->'authorHash')
  OR jsonb_typeof(a->'attachmentKind') IS DISTINCT FROM 'string' OR a->>'attachmentKind' NOT IN ('image','video','file','miniprogram')
  OR jsonb_typeof(a->'sourceRef') IS DISTINCT FROM 'string' OR octet_length(a->>'sourceRef') NOT BETWEEN 1 AND 16384
  OR jsonb_typeof(a->'attachmentId') IS DISTINCT FROM 'number' OR COALESCE(a->>'attachmentId','') !~ '^[1-9][0-9]{0,9}$'
  OR jsonb_typeof(c->'credentialGeneration') IS DISTINCT FROM 'string' OR COALESCE(c->>'credentialGeneration','') !~ '^[0-9a-f]{64}$'
  OR c->'credentialFingerprint' IS DISTINCT FROM c->'credentialGeneration'
 THEN RAISE EXCEPTION 'media source evidence mismatch' USING ERRCODE='23514';END IF;
 RETURN jsonb_build_object('kind','ready','requestId',p_request::text,'holdId',p_hold::text,'eventId',a->'eventId','corpId',a->'corpId',
  'origin',a->'origin','sourceSnapshotHash',a->'sourceSnapshotHash','authorHash',a->'authorHash','attachmentIndex',p_index,
  'attachmentKind',a->'attachmentKind','sourceRef',a->'sourceRef','assetId',a->>'attachmentId','assetHash',p_hash,'credentialGeneration',c->'credentialGeneration');
END $source$;
CREATE FUNCTION public.wcb_media_prepare_candidate_v1(p_hold uuid,p_index integer,p_asset_hash text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $prepare$
DECLARE s jsonb;v_id uuid:=gen_random_uuid();old public.wcb_welcome_media_request_v217%ROWTYPE;n bigint;
BEGIN
 s:=public.wcb_media_source_v217(p_hold,p_index,p_asset_hash,v_id);
 IF s IS NULL THEN RETURN jsonb_build_object('kind','hold','holdId',p_hold::text,'attachmentIndex',p_index);END IF;
 SELECT * INTO old FROM public.wcb_welcome_media_request_v217 WHERE hold_id=p_hold AND attachment_index=p_index FOR UPDATE;
 IF old.request_id IS NOT NULL THEN RETURN jsonb_build_object('kind','hold','holdId',p_hold::text,'attachmentIndex',p_index);END IF;
 n:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 INSERT INTO public.wcb_welcome_media_request_v217 VALUES(v_id,p_hold,p_index,s,p_asset_hash,txid_current(),n);
 RETURN s;
END $prepare$;
CREATE FUNCTION public.wcb_media_mark_candidate_v1(p_source text,p_hash text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $mark$
DECLARE s jsonb;fresh jsonb;r public.wcb_welcome_media_request_v217%ROWTYPE;v_mark uuid:=gen_random_uuid();n bigint;
BEGIN
 IF p_source IS NULL OR octet_length(p_source)>32768 OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'media mark invalid' USING ERRCODE='22023';END IF;
 IF (p_source IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'media mark invalid' USING ERRCODE='22023';END IF;
 s:=p_source::jsonb;
 IF COALESCE(s->>'holdId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR COALESCE(s->>'requestId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR COALESCE(s->>'attachmentIndex','') !~ '^[0-8]$' THEN RAISE EXCEPTION 'media mark invalid' USING ERRCODE='22023';END IF;
 fresh:=public.wcb_media_source_v217((s->>'holdId')::uuid,(s->>'attachmentIndex')::integer,p_hash,(s->>'requestId')::uuid);
 IF fresh IS NULL OR fresh IS DISTINCT FROM s THEN RAISE EXCEPTION 'media source changed' USING ERRCODE='23514';END IF;
 SELECT * INTO r FROM public.wcb_welcome_media_request_v217 WHERE request_id=(s->>'requestId')::uuid FOR UPDATE;
 IF r.request_id IS NULL OR r.source IS DISTINCT FROM s OR r.asset_hash IS DISTINCT FROM p_hash OR r.request_txid=txid_current() OR EXISTS(SELECT 1 FROM public.wcb_welcome_media_mark_v217 WHERE request_id=r.request_id) THEN RAISE EXCEPTION 'media already marked or mismatch' USING ERRCODE='23514';END IF;
 n:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 INSERT INTO public.wcb_welcome_media_mark_v217 VALUES(r.request_id,v_mark,txid_current(),p_hash,n);
 RETURN jsonb_build_object('kind','marked','requestId',r.request_id::text,'markId',v_mark::text);
END $mark$;
CREATE FUNCTION public.wcb_media_finish_candidate_v1(p_source text,p_mark text,p_outcome text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $finish$
DECLARE s jsonb;m jsonb;o jsonb;r public.wcb_welcome_media_request_v217%ROWTYPE;mk public.wcb_welcome_media_mark_v217%ROWTYPE;prior public.wcb_welcome_media_outcome_v217%ROWTYPE;n bigint;created bigint;typ text;ex bigint;digest text;
BEGIN
 PERFORM public.wcb_media_profile_v217();
 IF p_source IS NULL OR p_mark IS NULL OR p_outcome IS NULL OR octet_length(p_source)>32768 OR octet_length(p_mark)>2048 OR octet_length(p_outcome)>16384 THEN RAISE EXCEPTION 'media finish invalid' USING ERRCODE='22023';END IF;
 IF (p_source IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true OR (p_mark IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true OR (p_outcome IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'media finish invalid' USING ERRCODE='22023';END IF;
 s:=p_source::jsonb;m:=p_mark::jsonb;o:=p_outcome::jsonb;
 IF COALESCE(s->>'requestId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'media finish invalid' USING ERRCODE='22023';END IF;
 SELECT * INTO r FROM public.wcb_welcome_media_request_v217 WHERE request_id=(s->>'requestId')::uuid FOR UPDATE;
 SELECT * INTO mk FROM public.wcb_welcome_media_mark_v217 WHERE request_id=r.request_id;
 IF r.request_id IS NULL OR r.source IS DISTINCT FROM s OR mk.request_id IS NULL OR mk.mark_txid=txid_current() OR mk.asset_hash IS DISTINCT FROM r.asset_hash OR m IS DISTINCT FROM jsonb_build_object('kind','marked','requestId',r.request_id::text,'markId',mk.mark_id::text) THEN RAISE EXCEPTION 'media mark mismatch' USING ERRCODE='23514';END IF;
 digest:=encode(sha256(convert_to(p_outcome,'UTF8')),'hex');
 SELECT * INTO prior FROM public.wcb_welcome_media_outcome_v217 WHERE request_id=r.request_id;
 IF prior.request_id IS NOT NULL THEN
  IF prior.outcome_text IS DISTINCT FROM p_outcome OR prior.outcome_hash IS DISTINCT FROM digest THEN RAISE EXCEPTION 'media outcome conflict' USING ERRCODE='23514';END IF;
  RETURN jsonb_build_object('kind','recorded','holdId',r.hold_id::text,'attachmentIndex',r.attachment_index,'requestId',r.request_id::text);
 END IF;
 n:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF o=jsonb_build_object('kind','UNKNOWN') THEN
  INSERT INTO public.wcb_welcome_media_outcome_v217 VALUES(r.request_id,p_outcome,digest,'UNKNOWN',NULL,NULL,NULL,NULL,n);
 ELSE
  IF NOT (o ?& ARRAY['kind','type','mediaId','createdAt']) OR (SELECT count(*) FROM jsonb_object_keys(o))<>4 OR o->'kind' IS DISTINCT FROM to_jsonb('ACK'::text)
   OR jsonb_typeof(o->'type') IS DISTINCT FROM 'string' OR jsonb_typeof(o->'mediaId') IS DISTINCT FROM 'string' OR COALESCE(o->>'mediaId','') !~ '^[A-Za-z0-9_@.-]{1,512}$'
   OR jsonb_typeof(o->'createdAt') IS DISTINCT FROM 'number' OR COALESCE(o->>'createdAt','') !~ '^[1-9][0-9]{0,9}$' THEN RAISE EXCEPTION 'media acknowledgement invalid' USING ERRCODE='23514';END IF;
  typ:=CASE WHEN s->>'attachmentKind'='miniprogram' THEN 'image' ELSE s->>'attachmentKind' END; created:=(o->>'createdAt')::bigint;ex:=created+258900;
  IF o->>'type' IS DISTINCT FROM typ OR created>n+60 OR ex>2147483647 THEN RAISE EXCEPTION 'media acknowledgement invalid' USING ERRCODE='23514';END IF;
  INSERT INTO public.wcb_welcome_media_outcome_v217 VALUES(r.request_id,p_outcome,digest,'ACK',o->>'mediaId',typ,created,ex,n);
 END IF;
 RETURN jsonb_build_object('kind','recorded','holdId',r.hold_id::text,'attachmentIndex',r.attachment_index,'requestId',r.request_id::text);
END $finish$;
CREATE FUNCTION public.wcb_channel_welcome_media_observations_candidate_v1(p_hold uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $read$
DECLARE base jsonb;r public.wcb_welcome_media_request_v217%ROWTYPE;o public.wcb_welcome_media_outcome_v217%ROWTYPE;fresh jsonb;first_source jsonb;items jsonb:='[]'::jsonb;n bigint;v_count integer:=0;expected_count integer:=0;why text:='media_uncommissioned';raw_author text;av jsonb;attachments jsonb;
BEGIN
 PERFORM public.wcb_media_profile_v217();
 IF p_hold IS NULL THEN RAISE EXCEPTION 'media reference invalid' USING ERRCODE='22023';END IF;
 base:=public.wcb_channel_welcome_material_candidate_v1(p_hold);
 IF base->'holdId' IS DISTINCT FROM to_jsonb(p_hold::text) OR base->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text) OR jsonb_typeof(base->'corpId') IS DISTINCT FROM 'string' OR jsonb_typeof(base->'eventId') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'media hold mismatch' USING ERRCODE='23514';END IF;
 IF base->>'reason'='source_held' THEN why:='source_held';END IF;
 IF why<>'source_held' THEN
  SELECT e.author_text INTO raw_author FROM public.wcb_channel_hold_source_candidate_v1 pin JOIN public.wcl_accept_source_evidence_v1 e ON e.operation_id=pin.operation_id AND e.channel_id=pin.channel_id AND e.corp_id=pin.corp_id WHERE pin.hold_id=p_hold AND encode(sha256(convert_to(e.author_text,'UTF8')),'hex')=pin.author_hash;
  IF raw_author IS NULL OR octet_length(raw_author)>65536 THEN RAISE EXCEPTION 'media author unavailable' USING ERRCODE='23514';END IF;
  IF (raw_author IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'media author invalid' USING ERRCODE='23514';END IF;
  av:=raw_author::jsonb;attachments:=av->'author'->'welcome_words'->'attachments';
  -- The commissioned asset grant currently supports inline author only.
  IF av->'author'->'welcome_type' IS DISTINCT FROM '0'::jsonb OR jsonb_typeof(attachments) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',base->'corpId','eventId',base->'eventId','reason','media_uncommissioned','authorization','HOLD','requiresTrustedTransactionVerification',true);END IF;
  IF jsonb_array_length(attachments)>9 THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',base->'corpId','eventId',base->'eventId','reason','media_uncommissioned','authorization','HOLD','requiresTrustedTransactionVerification',true);END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(attachments) x(v) WHERE jsonb_typeof(x.v) IS DISTINCT FROM 'object' OR jsonb_typeof(x.v->'msgtype') IS DISTINCT FROM 'string' OR x.v->>'msgtype' NOT IN ('image','video','file','miniprogram','link')) THEN RAISE EXCEPTION 'media author invalid' USING ERRCODE='23514'; END IF;
  SELECT count(*) INTO expected_count FROM jsonb_array_elements(attachments) x(v) WHERE x.v->>'msgtype'<>'link';
  n:=floor(extract(epoch FROM clock_timestamp()))::bigint;
  FOR r IN SELECT * FROM public.wcb_welcome_media_request_v217 WHERE hold_id=p_hold ORDER BY attachment_index LOOP
   fresh:=public.wcb_media_source_v217(p_hold,r.attachment_index,r.asset_hash,r.request_id);
   SELECT * INTO o FROM public.wcb_welcome_media_outcome_v217 WHERE request_id=r.request_id;
   IF fresh IS NULL OR fresh IS DISTINCT FROM r.source OR o.request_id IS NULL OR o.state IS DISTINCT FROM 'ACK'
    OR o.created_at>n OR o.expires_at<=n OR o.expires_at>2147483647
    OR o.outcome_hash IS DISTINCT FROM encode(sha256(convert_to(o.outcome_text,'UTF8')),'hex')
    OR o.outcome_text::jsonb IS DISTINCT FROM jsonb_build_object('kind','ACK','type',o.provider_type,'mediaId',o.media_id,'createdAt',o.created_at)
    OR fresh->'corpId' IS DISTINCT FROM base->'corpId' OR fresh->'eventId' IS DISTINCT FROM base->'eventId'
   THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',base->'corpId','eventId',base->'eventId','reason','media_uncommissioned','authorization','HOLD','requiresTrustedTransactionVerification',true);END IF;
   IF first_source IS NULL THEN first_source:=fresh;
   ELSIF fresh->'authorHash' IS DISTINCT FROM first_source->'authorHash' OR fresh->'origin' IS DISTINCT FROM first_source->'origin' OR fresh->'sourceSnapshotHash' IS DISTINCT FROM first_source->'sourceSnapshotHash' OR fresh->'credentialGeneration' IS DISTINCT FROM first_source->'credentialGeneration' THEN
    RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',base->'corpId','eventId',base->'eventId','reason','media_uncommissioned','authorization','HOLD','requiresTrustedTransactionVerification',true);
   END IF;
   items:=items||jsonb_build_array(jsonb_build_object('index',r.attachment_index,'kind',fresh->'attachmentKind','sourceRef',fresh->'sourceRef','mediaId',o.media_id,'expiresAt',o.expires_at));v_count:=v_count+1;
  END LOOP;
  -- Re-sample after every potentially slow source/credential check; the
  -- earlier per-row snapshot alone cannot guarantee an unexpired return.
  n:=floor(extract(epoch FROM clock_timestamp()))::bigint;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(items) x(v) WHERE (x.v->>'expiresAt')::bigint<=n) THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',base->'corpId','eventId',base->'eventId','reason','media_uncommissioned','authorization','HOLD','requiresTrustedTransactionVerification',true); END IF;
  IF v_count>0 AND v_count=expected_count THEN RETURN jsonb_build_object('version',1,'kind','observed','holdId',p_hold::text,'corpId',base->'corpId','eventId',base->'eventId','authorHash',first_source->'authorHash','origin',first_source->'origin','sourceSnapshotHash',first_source->'sourceSnapshotHash','credentialGeneration',first_source->'credentialGeneration','dbNow',n,'entries',items,'authorization','HOLD','requiresTrustedTransactionVerification',true); END IF;
 END IF;
 RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',base->'corpId','eventId',base->'eventId','reason',why,'authorization','HOLD','requiresTrustedTransactionVerification',true);
END $read$;
REVOKE ALL ON FUNCTION public.wcb_media_immutable_v217(),public.wcb_media_profile_v217(),public.wcb_media_source_v217(uuid,integer,text,uuid),public.wcb_media_prepare_candidate_v1(uuid,integer,text),public.wcb_media_mark_candidate_v1(text,text),public.wcb_media_finish_candidate_v1(text,text,text),public.wcb_channel_welcome_media_observations_candidate_v1(uuid) FROM PUBLIC;
ALTER FUNCTION public.wcb_media_immutable_v217() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_media_profile_v217() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_media_source_v217(uuid,integer,text,uuid) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_media_prepare_candidate_v1(uuid,integer,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_media_mark_candidate_v1(text,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_media_finish_candidate_v1(text,text,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_welcome_media_observations_candidate_v1(uuid) OWNER TO "${owner}";
`;
}
