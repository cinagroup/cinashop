/** Source-only: requires exact 217 accept/asset/ledger sources; no GRANT. */
export interface ContentGrantBinding {owner:string;assetOrigin:string}
export function renderContentGrantCandidate(v:ContentGrantBinding):string {
 const {owner,assetOrigin:origin}=v;
 if(typeof owner!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(owner)||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/u.test(origin))throw Error('content_binding_invalid');
 let u:URL;try{u=new URL(origin);}catch{throw Error('content_binding_invalid');}if(u.origin!==origin||u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw Error('content_binding_invalid');
 return `
CREATE TABLE public.wcb_channel_content_bundle_v218 (
 operation_id uuid PRIMARY KEY REFERENCES public.work_channel_operation(operation_id) ON DELETE RESTRICT,
 author_hash text NOT NULL CHECK(author_hash ~ '^[0-9a-f]{64}$'), bundle_text text NOT NULL CHECK(octet_length(bundle_text) BETWEEN 1 AND 65536),
 bundle_hash text NOT NULL CHECK(bundle_hash ~ '^[0-9a-f]{64}$'), item_count integer NOT NULL CHECK(item_count BETWEEN 0 AND 9),transaction_id bigint NOT NULL
);
CREATE TABLE public.wcb_channel_content_grant_v218 (
 operation_id uuid NOT NULL, attachment_index integer NOT NULL CHECK(attachment_index BETWEEN 0 AND 8),
 corp_id varchar(18) NOT NULL, channel_id integer NOT NULL,actor_id integer NOT NULL,author_revision integer NOT NULL,author_hash text NOT NULL,
 attachment_kind text NOT NULL, source_ref text NOT NULL,attachment_id integer NOT NULL,object_key text NOT NULL,object_size integer NOT NULL,content_type text NOT NULL,
 asset_hash text NOT NULL CHECK(asset_hash ~ '^[0-9a-f]{64}$'), transaction_id bigint NOT NULL,
 PRIMARY KEY(operation_id,attachment_index), FOREIGN KEY(operation_id) REFERENCES public.wcb_channel_content_bundle_v218(operation_id) DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(operation_id,attachment_index) REFERENCES public.wcb_channel_asset_grant_candidate_v1(operation_id,attachment_index) ON DELETE RESTRICT
);
CREATE FUNCTION public.wcb_content_immutable_v218() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $i$
BEGIN RAISE EXCEPTION 'content grant immutable' USING ERRCODE='23514';END $i$;
CREATE TRIGGER content_bundle_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_channel_content_bundle_v218 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_content_immutable_v218();
CREATE TRIGGER content_grant_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_channel_content_grant_v218 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_content_immutable_v218();
REVOKE ALL ON public.wcb_channel_content_bundle_v218,public.wcb_channel_content_grant_v218 FROM PUBLIC;
ALTER TABLE public.wcb_channel_content_bundle_v218 OWNER TO "${owner}";
ALTER TABLE public.wcb_channel_content_grant_v218 OWNER TO "${owner}";
-- Trusted authenticated admin gateway calls this only inside accepted-operation
-- transaction, after the 217 asset grant producer and before live recheck.
CREATE FUNCTION public.wcb_channel_content_pending_candidate_v1(p_operation_id uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $pending$
DECLARE o public.work_channel_operation%ROWTYPE;e public.wcl_accept_source_evidence_v1%ROWTYPE;r public.wcl_accept_reservation_v1%ROWTYPE;g public.wcb_channel_asset_grant_candidate_v1%ROWTYPE;
 arr jsonb;it jsonb;typ text;src text;path text;idx integer;items jsonb:='[]'::jsonb;cnt integer:=0;
BEGIN
 IF p_operation_id IS NULL THEN RAISE EXCEPTION 'content reference invalid' USING ERRCODE='22023';END IF;
 SELECT * INTO o FROM public.work_channel_operation WHERE operation_id=p_operation_id FOR UPDATE;
 SELECT * INTO e FROM public.wcl_accept_source_evidence_v1 WHERE operation_id=p_operation_id;
 SELECT * INTO r FROM public.wcl_accept_reservation_v1 WHERE operation_id=p_operation_id;
 IF o.operation_id IS NULL OR e.operation_id IS NULL OR r.operation_id IS NULL OR r.transaction_id IS DISTINCT FROM txid_current() OR o.source IS DISTINCT FROM 'ADMIN' OR o.kind NOT IN ('CREATE','UPDATE') OR o.status IS DISTINCT FROM 'PENDING' OR o.actor_id IS NULL OR o.actor_id<1 THEN RAISE EXCEPTION 'content operation mismatch' USING ERRCODE='23514';END IF;
 PERFORM public.wcl_accept_evidence_check_v1(p_operation_id);
 IF e.author_text IS NULL OR octet_length(e.author_text)>65536 THEN RAISE EXCEPTION 'content author invalid' USING ERRCODE='23514';END IF;
 IF (e.author_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'content author invalid' USING ERRCODE='23514';END IF;
 IF e.author_text::jsonb->'author'->'welcome_type' IS DISTINCT FROM '0'::jsonb THEN RETURN jsonb_build_object('version',1,'kind','unavailable','operationId',p_operation_id::text,'reason','unsupported_source','authorization','HOLD');END IF;
 arr:=e.author_text::jsonb->'author'->'welcome_words'->'attachments';
 IF jsonb_typeof(arr) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'content author invalid' USING ERRCODE='23514'; END IF;
 IF jsonb_array_length(arr)>9 THEN RAISE EXCEPTION 'content author invalid' USING ERRCODE='23514'; END IF;
 FOR idx IN 0..jsonb_array_length(arr)-1 LOOP
  it:=arr->idx;IF jsonb_typeof(it) IS DISTINCT FROM 'object' OR jsonb_typeof(it->'msgtype') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'content item invalid' USING ERRCODE='23514';END IF;
  typ:=it->>'msgtype';IF typ='link' THEN CONTINUE;END IF;
  IF typ NOT IN ('image','video','file','miniprogram') THEN RETURN jsonb_build_object('version',1,'kind','unavailable','operationId',p_operation_id::text,'reason','unsupported_source','authorization','HOLD');END IF;
  src:=CASE typ WHEN 'image' THEN it->'image'->>'pic_url' WHEN 'miniprogram' THEN it->'miniprogram'->>'pic_url' WHEN 'video' THEN it->'video'->>'url' ELSE it->'file'->>'url' END;
  IF src IS NULL OR src='' THEN RAISE EXCEPTION 'content item invalid' USING ERRCODE='23514';END IF;
  IF left(src,length('${origin}'))='${origin}' THEN path:=substring(src FROM length('${origin}')+1);ELSE path:=src;END IF;
  IF path !~ '^/api/assets/[1-9][0-9]{0,9}$' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','operationId',p_operation_id::text,'reason','unsupported_source','authorization','HOLD');END IF;
  IF substring(path FROM length('/api/assets/')+1)::bigint>2147483647 THEN RETURN jsonb_build_object('version',1,'kind','unavailable','operationId',p_operation_id::text,'reason','unsupported_source','authorization','HOLD');END IF;
  SELECT * INTO g FROM public.wcb_channel_asset_grant_candidate_v1 WHERE operation_id=p_operation_id AND attachment_index=idx;
  IF g.operation_id IS NULL OR g.transaction_id IS DISTINCT FROM txid_current() OR g.attachment_kind IS DISTINCT FROM typ OR g.source_ref IS DISTINCT FROM src OR ROW(g.corp_id,g.channel_id,g.actor_id,g.author_revision,g.author_hash) IS DISTINCT FROM ROW(o.corp_id,o.channel_id,o.actor_id,o.author_revision,o.author_hash) OR path IS DISTINCT FROM '/api/assets/'||g.attachment_id::text THEN RAISE EXCEPTION 'content grant mismatch' USING ERRCODE='23514';END IF;
  items:=items||jsonb_build_array(jsonb_build_object('index',idx,'kind',g.attachment_kind,'sourceRef',g.source_ref,'attachmentId',g.attachment_id,'objectKey',g.object_key,'size',g.object_size,'contentType',g.content_type));cnt:=cnt+1;
 END LOOP;
 IF (SELECT count(*) FROM public.wcb_channel_asset_grant_candidate_v1 WHERE operation_id=p_operation_id)<>cnt THEN RAISE EXCEPTION 'content grant set mismatch' USING ERRCODE='23514';END IF;
 RETURN jsonb_build_object('version',1,'kind','pending','operationId',o.operation_id::text,'corpId',o.corp_id,'channelId',o.channel_id,'actorId',o.actor_id,'authorRevision',o.author_revision,'authorHash',o.author_hash,'items',items,'authorization','HOLD');
END $pending$;
CREATE FUNCTION public.wcb_channel_content_capture_candidate_v1(p_operation_id uuid,p_bundle_text text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $capture$
DECLARE pending jsonb;b jsonb;its jsonb;exp jsonb;it jsonb;v_index integer;v_hash text;expected text;pieces text[]:=ARRAY[]::text[];pos integer;g public.wcb_channel_asset_grant_candidate_v1%ROWTYPE;old public.wcb_channel_content_bundle_v218%ROWTYPE;
BEGIN
 IF p_operation_id IS NULL OR p_bundle_text IS NULL OR octet_length(p_bundle_text)>65536 THEN RAISE EXCEPTION 'content bundle invalid' USING ERRCODE='22023';END IF;
 IF (p_bundle_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'content bundle invalid' USING ERRCODE='22023';END IF;
 b:=p_bundle_text::jsonb;
 IF NOT (b ?& ARRAY['version','operationId','items']) OR (SELECT count(*) FROM jsonb_object_keys(b))<>3 OR b->'version' IS DISTINCT FROM '1'::jsonb OR b->'operationId' IS DISTINCT FROM to_jsonb(p_operation_id::text) OR jsonb_typeof(b->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'content bundle invalid' USING ERRCODE='22023';END IF;
 its:=b->'items';IF jsonb_array_length(its)>9 THEN RAISE EXCEPTION 'content bundle invalid' USING ERRCODE='22023';END IF;
 pending:=public.wcb_channel_content_pending_candidate_v1(p_operation_id);
 IF pending->>'kind' IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'content source unavailable' USING ERRCODE='23514';END IF;
 exp:=pending->'items';IF jsonb_array_length(its) IS DISTINCT FROM jsonb_array_length(exp) THEN RAISE EXCEPTION 'content set mismatch' USING ERRCODE='23514';END IF;
 FOR pos IN 0..jsonb_array_length(its)-1 LOOP
  it:=its->pos;
  IF jsonb_typeof(it) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'content item invalid' USING ERRCODE='22023';END IF;
  IF NOT (it ?& ARRAY['index','assetHash']) OR (SELECT count(*) FROM jsonb_object_keys(it))<>2 OR jsonb_typeof(it->'index') IS DISTINCT FROM 'number' OR COALESCE(it->>'index','') !~ '^[0-8]$' OR jsonb_typeof(it->'assetHash') IS DISTINCT FROM 'string' OR COALESCE(it->>'assetHash','') !~ '^[0-9a-f]{64}$' OR it->'index' IS DISTINCT FROM exp->pos->'index' THEN RAISE EXCEPTION 'content item invalid' USING ERRCODE='23514';END IF;
  v_index:=(it->>'index')::integer;v_hash:=it->>'assetHash';
  pieces:=array_append(pieces,'{"index":'||v_index::text||',"assetHash":"'||v_hash||'"}');
 END LOOP;
 expected:='{"version":1,"operationId":"'||p_operation_id::text||'","items":['||array_to_string(pieces,',')||']}';
 IF p_bundle_text IS DISTINCT FROM expected THEN RAISE EXCEPTION 'content bundle noncanonical' USING ERRCODE='23514';END IF;
 SELECT * INTO old FROM public.wcb_channel_content_bundle_v218 WHERE operation_id=p_operation_id;
 IF old.operation_id IS NOT NULL THEN
  IF old.bundle_text IS DISTINCT FROM p_bundle_text OR old.author_hash IS DISTINCT FROM pending->>'authorHash' THEN RAISE EXCEPTION 'content bundle conflict' USING ERRCODE='23514';END IF;
  RETURN jsonb_build_object('version',1,'kind','captured','operationId',p_operation_id::text,'itemCount',jsonb_array_length(its),'authorization','HOLD');
 END IF;
 INSERT INTO public.wcb_channel_content_bundle_v218 VALUES(p_operation_id,pending->>'authorHash',p_bundle_text,encode(sha256(convert_to(p_bundle_text,'UTF8')),'hex'),jsonb_array_length(its),txid_current());
 FOR pos IN 0..jsonb_array_length(its)-1 LOOP
  it:=its->pos;v_index:=(it->>'index')::integer;v_hash:=it->>'assetHash';
  SELECT * INTO STRICT g FROM public.wcb_channel_asset_grant_candidate_v1 WHERE operation_id=p_operation_id AND attachment_index=v_index;
  INSERT INTO public.wcb_channel_content_grant_v218 VALUES(g.operation_id,g.attachment_index,g.corp_id,g.channel_id,g.actor_id,g.author_revision,g.author_hash,g.attachment_kind,g.source_ref,g.attachment_id,g.object_key,g.object_size,g.content_type,v_hash,txid_current());
 END LOOP;
 RETURN jsonb_build_object('version',1,'kind','captured','operationId',p_operation_id::text,'itemCount',jsonb_array_length(its),'authorization','HOLD');
END $capture$;
CREATE FUNCTION public.wcb_content_close_v218() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $close$
DECLARE b public.wcb_channel_content_bundle_v218%ROWTYPE;pending jsonb;bundle jsonb;item jsonb;pos integer;pieces text[]:=ARRAY[]::text[];expected text;g public.wcb_channel_content_grant_v218%ROWTYPE;a public.wcb_channel_asset_grant_candidate_v1%ROWTYPE;
BEGIN
 SELECT * INTO STRICT b FROM public.wcb_channel_content_bundle_v218 WHERE operation_id=NEW.operation_id;
 pending:=public.wcb_channel_content_pending_candidate_v1(NEW.operation_id);
 IF (b.bundle_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'content closure invalid' USING ERRCODE='23514';END IF;
 bundle:=b.bundle_text::jsonb;
 IF NOT (bundle ?& ARRAY['version','operationId','items']) OR (SELECT count(*) FROM jsonb_object_keys(bundle))<>3 OR bundle->'version' IS DISTINCT FROM '1'::jsonb OR bundle->'operationId' IS DISTINCT FROM to_jsonb(b.operation_id::text) OR jsonb_typeof(bundle->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'content closure invalid' USING ERRCODE='23514';END IF;
 IF jsonb_array_length(bundle->'items') IS DISTINCT FROM b.item_count THEN RAISE EXCEPTION 'content closure invalid' USING ERRCODE='23514';END IF;
 IF pending->>'kind' IS DISTINCT FROM 'pending' OR b.transaction_id IS DISTINCT FROM txid_current() OR b.author_hash IS DISTINCT FROM pending->>'authorHash' OR b.bundle_hash IS DISTINCT FROM encode(sha256(convert_to(b.bundle_text,'UTF8')),'hex') OR b.item_count IS DISTINCT FROM jsonb_array_length(pending->'items') OR (SELECT count(*) FROM public.wcb_channel_content_grant_v218 WHERE operation_id=b.operation_id)<>b.item_count THEN RAISE EXCEPTION 'content closure mismatch' USING ERRCODE='23514';END IF;
 FOR pos IN 0..b.item_count-1 LOOP
  item:=bundle->'items'->pos;
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'content closure invalid' USING ERRCODE='23514';END IF;
  IF NOT (item ?& ARRAY['index','assetHash']) OR (SELECT count(*) FROM jsonb_object_keys(item))<>2 OR jsonb_typeof(item->'index') IS DISTINCT FROM 'number' OR COALESCE(item->>'index','') !~ '^[0-8]$' OR jsonb_typeof(item->'assetHash') IS DISTINCT FROM 'string' OR COALESCE(item->>'assetHash','') !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'content closure invalid' USING ERRCODE='23514';END IF;
  pieces:=array_append(pieces,'{"index":'||(item->>'index')||',"assetHash":"'||(item->>'assetHash')||'"}');
  SELECT * INTO STRICT g FROM public.wcb_channel_content_grant_v218 WHERE operation_id=b.operation_id AND attachment_index=(item->>'index')::integer;
  SELECT * INTO STRICT a FROM public.wcb_channel_asset_grant_candidate_v1 WHERE operation_id=b.operation_id AND attachment_index=g.attachment_index;
  IF item->'index' IS DISTINCT FROM pending->'items'->pos->'index' OR item->'assetHash' IS DISTINCT FROM to_jsonb(g.asset_hash) OR g.transaction_id IS DISTINCT FROM txid_current()
   OR ROW(g.corp_id,g.channel_id,g.actor_id,g.author_revision,g.author_hash,g.attachment_kind,g.source_ref,g.attachment_id,g.object_key,g.object_size,g.content_type) IS DISTINCT FROM ROW(a.corp_id,a.channel_id,a.actor_id,a.author_revision,a.author_hash,a.attachment_kind,a.source_ref,a.attachment_id,a.object_key,a.object_size,a.content_type)
  THEN RAISE EXCEPTION 'content item closure mismatch' USING ERRCODE='23514';END IF;
 END LOOP;
 expected:='{"version":1,"operationId":"'||b.operation_id::text||'","items":['||array_to_string(pieces,',')||']}';
 IF b.bundle_text IS DISTINCT FROM expected THEN RAISE EXCEPTION 'content closure noncanonical' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $close$;
CREATE CONSTRAINT TRIGGER content_bundle_close AFTER INSERT ON public.wcb_channel_content_bundle_v218 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_content_close_v218();
CREATE CONSTRAINT TRIGGER content_grant_close AFTER INSERT ON public.wcb_channel_content_grant_v218 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_content_close_v218();
CREATE FUNCTION public.wcb_channel_asset_content_authorization_candidate_v218(p_hold uuid,p_index integer) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $auth$
DECLARE a jsonb;b public.wcb_channel_content_bundle_v218%ROWTYPE;g public.wcb_channel_content_grant_v218%ROWTYPE;ag public.wcb_channel_asset_grant_candidate_v1%ROWTYPE;
BEGIN
 a:=public.wcb_channel_asset_authorization_candidate_v1(p_hold,p_index);
 IF a->>'kind'='unavailable' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'reason','asset_unavailable','authorization','HOLD');END IF;
 IF a->'kind' IS DISTINCT FROM to_jsonb('authorized'::text) OR a->'holdId' IS DISTINCT FROM to_jsonb(p_hold::text) OR a->'attachmentIndex' IS DISTINCT FROM to_jsonb(p_index) OR COALESCE(a->>'operationId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'content authorization source mismatch' USING ERRCODE='23514'; END IF;
 SELECT * INTO b FROM public.wcb_channel_content_bundle_v218 WHERE operation_id=(a->>'operationId')::uuid;
 SELECT * INTO g FROM public.wcb_channel_content_grant_v218 WHERE operation_id=(a->>'operationId')::uuid AND attachment_index=p_index;
 IF b.operation_id IS NULL OR g.operation_id IS NULL THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'reason','content_missing','authorization','HOLD');END IF;
 SELECT * INTO ag FROM public.wcb_channel_asset_grant_candidate_v1 WHERE operation_id=g.operation_id AND attachment_index=g.attachment_index;
 IF ag.operation_id IS NULL OR b.author_hash IS DISTINCT FROM g.author_hash OR b.transaction_id IS DISTINCT FROM g.transaction_id OR b.bundle_hash IS DISTINCT FROM encode(sha256(convert_to(b.bundle_text,'UTF8')),'hex')
  OR a->'corpId' IS DISTINCT FROM to_jsonb(g.corp_id::text) OR a->'authorHash' IS DISTINCT FROM to_jsonb(g.author_hash) OR a->'sourceSnapshotHash' IS DISTINCT FROM to_jsonb(g.author_hash) OR a->'origin' IS DISTINCT FROM to_jsonb('inline'::text)
  OR a->'attachmentKind' IS DISTINCT FROM to_jsonb(g.attachment_kind) OR a->'sourceRef' IS DISTINCT FROM to_jsonb(g.source_ref) OR a->'attachmentId' IS DISTINCT FROM to_jsonb(g.attachment_id)
  OR ROW(g.corp_id,g.channel_id,g.actor_id,g.author_revision,g.author_hash,g.attachment_kind,g.source_ref,g.attachment_id,g.object_key,g.object_size,g.content_type) IS DISTINCT FROM ROW(ag.corp_id,ag.channel_id,ag.actor_id,ag.author_revision,ag.author_hash,ag.attachment_kind,ag.source_ref,ag.attachment_id,ag.object_key,ag.object_size,ag.content_type)
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b.bundle_text::jsonb->'items') x(v) WHERE x.v->'index'=to_jsonb(p_index) AND x.v->'assetHash'=to_jsonb(g.asset_hash))
 THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'reason','content_mismatch','authorization','HOLD'); END IF;
 RETURN a||jsonb_build_object('assetHash',g.asset_hash);
END $auth$;
CREATE FUNCTION public.wcb_channel_media_content_proof_candidate_v218(p_hold uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $proof$
DECLARE obs jsonb;entry jsonb;auth jsonb;req public.wcb_welcome_media_request_v217%ROWTYPE;assets jsonb:='[]'::jsonb;idx integer;n bigint;
BEGIN
 obs:=public.wcb_channel_welcome_media_observations_candidate_v1(p_hold);
 IF obs->>'kind'='unavailable' THEN RETURN obs;END IF;
 IF obs->>'kind' IS DISTINCT FROM 'observed' OR obs->'holdId' IS DISTINCT FROM to_jsonb(p_hold::text) OR obs->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text) OR jsonb_typeof(obs->'entries') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'media observation mismatch' USING ERRCODE='23514';END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(obs->'entries') LOOP
  IF jsonb_typeof(entry->'index') IS DISTINCT FROM 'number' OR COALESCE(entry->>'index','') !~ '^[0-8]$' THEN RAISE EXCEPTION 'media observation mismatch' USING ERRCODE='23514';END IF;
  idx:=(entry->>'index')::integer;auth:=public.wcb_channel_asset_content_authorization_candidate_v218(p_hold,idx);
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
REVOKE ALL ON FUNCTION public.wcb_content_immutable_v218(),public.wcb_content_close_v218(),public.wcb_channel_content_pending_candidate_v1(uuid),public.wcb_channel_content_capture_candidate_v1(uuid,text),public.wcb_channel_asset_content_authorization_candidate_v218(uuid,integer),public.wcb_channel_media_content_proof_candidate_v218(uuid) FROM PUBLIC;
ALTER FUNCTION public.wcb_content_immutable_v218() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_content_close_v218() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_content_pending_candidate_v1(uuid) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_content_capture_candidate_v1(uuid,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_asset_content_authorization_candidate_v218(uuid,integer) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_media_content_proof_candidate_v218(uuid) OWNER TO "${owner}";
`;
}
