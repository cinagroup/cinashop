/** Source-only body replacement on the exact218 candidate. Never install this
 * without the219 owned-revision authorization dependencies and native review. */
export interface InheritedMediaBinding {owner:string}
export function renderInheritedMediaCandidate(v:InheritedMediaBinding):string {
 const owner=v.owner;if(typeof owner!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(owner))throw Error('inherited_media_binding_invalid');
 return `
CREATE OR REPLACE FUNCTION public.wcb_media_source_v217(p_hold uuid,p_index integer,p_hash text,p_request uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $source$
DECLARE a jsonb;c jsonb;
BEGIN
 PERFORM public.wcb_media_profile_v217();
 IF p_hold IS NULL OR p_index IS NULL OR p_index NOT BETWEEN 0 AND 8 OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR p_request IS NULL THEN RAISE EXCEPTION 'media reference invalid' USING ERRCODE='22023';END IF;
 a:=public.wcb_channel_asset_content_authorization_v219(p_hold,p_index);
 c:=public.wcb_media_credential_context_candidate_v1(p_hold);
 IF a->>'kind'='unavailable' OR c->>'kind'='unavailable' THEN RETURN NULL;END IF;
 IF jsonb_typeof(a) IS DISTINCT FROM 'object' OR jsonb_typeof(c) IS DISTINCT FROM 'object'
  OR a->'version' IS DISTINCT FROM '1'::jsonb OR c->'version' IS DISTINCT FROM '1'::jsonb
  OR a->'kind' IS DISTINCT FROM to_jsonb('authorized'::text) OR c->'kind' IS DISTINCT FROM to_jsonb('observed'::text)
  OR a->'holdId' IS DISTINCT FROM to_jsonb(p_hold::text) OR c->'holdId' IS DISTINCT FROM to_jsonb(p_hold::text)
  OR a->'attachmentIndex' IS DISTINCT FROM to_jsonb(p_index) OR a->'corpId' IS DISTINCT FROM c->'corpId' OR a->'eventId' IS DISTINCT FROM c->'eventId' OR a->'authorHash' IS DISTINCT FROM c->'authorHash'
  OR a->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text) OR c->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text)
  OR a->'assetHash' IS DISTINCT FROM to_jsonb(p_hash)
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
CREATE OR REPLACE FUNCTION public.wcb_channel_welcome_media_observations_candidate_v1(p_hold uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $read$
DECLARE base jsonb;r public.wcb_welcome_media_request_v217%ROWTYPE;o public.wcb_welcome_media_outcome_v217%ROWTYPE;fresh jsonb;first_source jsonb;items jsonb:='[]'::jsonb;n bigint;v_count integer:=0;expected_count integer:=0;why text:='media_uncommissioned';raw_author text;av jsonb;attachments jsonb;selection jsonb;expected_origin text;expected_snapshot text;pinned_author_hash text;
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
  av:=raw_author::jsonb;pinned_author_hash:=encode(sha256(convert_to(raw_author,'UTF8')),'hex');
  IF av->'author'->'welcome_type'='0'::jsonb THEN
   attachments:=av->'author'->'welcome_words'->'attachments';expected_origin:='inline';expected_snapshot:=pinned_author_hash;
  ELSIF av->'author'->'welcome_type'='1'::jsonb THEN
   selection:=public.wcb_channel_inherited_selection_candidate_v1(p_hold);
   IF selection->>'kind'='unavailable' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',base->'corpId','eventId',base->'eventId','reason','media_uncommissioned','authorization','HOLD','requiresTrustedTransactionVerification',true); END IF;
   IF selection->>'kind' IS DISTINCT FROM 'observed' OR selection->'holdId' IS DISTINCT FROM to_jsonb(p_hold::text) OR selection->'corpId' IS DISTINCT FROM base->'corpId' OR selection->'eventId' IS DISTINCT FROM base->'eventId'
    OR selection->'authorHash' IS DISTINCT FROM to_jsonb(pinned_author_hash) OR selection->'origin' IS DISTINCT FROM to_jsonb('inherited'::text) OR selection->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text) OR selection->'requiresTrustedTransactionVerification' IS DISTINCT FROM 'true'::jsonb
    OR COALESCE(selection->>'sourceSnapshotHash','') !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'media inherited source mismatch' USING ERRCODE='23514'; END IF;
   expected_origin:='inherited';expected_snapshot:=selection->>'sourceSnapshotHash';
   IF selection->>'branch'='none' AND selection->'selected'='null'::jsonb THEN attachments:='[]'::jsonb;
   ELSE
    IF COALESCE(selection->>'branch','') NOT IN ('member','default') OR jsonb_typeof(selection->'selected') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'media inherited source mismatch' USING ERRCODE='23514';END IF;
    IF selection->'selected'->'attachmentsText'='null'::jsonb OR selection->'selected'->>'attachmentsText'='null' THEN attachments:='[]'::jsonb;
    ELSE
     IF (selection->'selected'->>'attachmentsText' IS JSON ARRAY WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',base->'corpId','eventId',base->'eventId','reason','media_uncommissioned','authorization','HOLD','requiresTrustedTransactionVerification',true); END IF;
     attachments:=(selection->'selected'->>'attachmentsText')::jsonb;
    END IF;
   END IF;
  ELSE RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',base->'corpId','eventId',base->'eventId','reason','media_uncommissioned','authorization','HOLD','requiresTrustedTransactionVerification',true); END IF;
  IF jsonb_typeof(attachments) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',base->'corpId','eventId',base->'eventId','reason','media_uncommissioned','authorization','HOLD','requiresTrustedTransactionVerification',true); END IF;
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
    OR fresh->'authorHash' IS DISTINCT FROM to_jsonb(pinned_author_hash) OR fresh->'origin' IS DISTINCT FROM to_jsonb(expected_origin) OR fresh->'sourceSnapshotHash' IS DISTINCT FROM to_jsonb(expected_snapshot)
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
CREATE FUNCTION public.wcb_channel_media_content_proof_v219(p_hold uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $proof$
DECLARE obs jsonb;entry jsonb;auth jsonb;req public.wcb_welcome_media_request_v217%ROWTYPE;assets jsonb:='[]'::jsonb;idx integer;n bigint;
BEGIN
 obs:=public.wcb_channel_welcome_media_observations_candidate_v1(p_hold);
 IF obs->>'kind'='unavailable' THEN RETURN obs;END IF;
 IF obs->>'kind' IS DISTINCT FROM 'observed' OR obs->'holdId' IS DISTINCT FROM to_jsonb(p_hold::text) OR obs->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text) OR jsonb_typeof(obs->'entries') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'media observation mismatch' USING ERRCODE='23514';END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(obs->'entries') LOOP
  IF jsonb_typeof(entry->'index') IS DISTINCT FROM 'number' OR COALESCE(entry->>'index','') !~ '^[0-8]$' THEN RAISE EXCEPTION 'media observation mismatch' USING ERRCODE='23514';END IF;
  idx:=(entry->>'index')::integer;auth:=public.wcb_channel_asset_content_authorization_v219(p_hold,idx);
  SELECT * INTO req FROM public.wcb_welcome_media_request_v217 WHERE hold_id=p_hold AND attachment_index=idx;
  IF auth->>'kind' IS DISTINCT FROM 'authorized' OR req.request_id IS NULL OR req.asset_hash IS DISTINCT FROM auth->>'assetHash' OR req.source->'assetHash' IS DISTINCT FROM auth->'assetHash'
   OR entry->'kind' IS DISTINCT FROM auth->'attachmentKind' OR entry->'sourceRef' IS DISTINCT FROM auth->'sourceRef'
   OR obs->'corpId' IS DISTINCT FROM auth->'corpId' OR obs->'eventId' IS DISTINCT FROM auth->'eventId' OR obs->'authorHash' IS DISTINCT FROM auth->'authorHash' OR obs->'sourceSnapshotHash' IS DISTINCT FROM auth->'sourceSnapshotHash' OR obs->'origin' IS DISTINCT FROM auth->'origin'
   THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',obs->'corpId','eventId',obs->'eventId','reason','media_uncommissioned','authorization','HOLD','requiresTrustedTransactionVerification',true);END IF;
  assets:=assets||jsonb_build_array(jsonb_build_object('index',idx,'assetHash',req.asset_hash));
 END LOOP;
 n:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(obs->'entries') x(v) WHERE (x.v->>'expiresAt')::bigint<=n) THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'corpId',obs->'corpId','eventId',obs->'eventId','reason','media_uncommissioned','authorization','HOLD','requiresTrustedTransactionVerification',true);END IF;
 RETURN obs||jsonb_build_object('dbNow',n,'assets',assets);
END $proof$;
REVOKE ALL ON FUNCTION public.wcb_channel_media_content_proof_v219(uuid) FROM PUBLIC;
ALTER FUNCTION public.wcb_channel_media_content_proof_v219(uuid) OWNER TO "${owner}";
`;
}
