import type {AssetObservationBinding} from './workCallbackAssetObservation';
/** The trusted admin gateway must call capture in the *same* transaction as its
 * accepted CREATE/UPDATE, between live-authority checks. Nothing is granted. */
export function renderAssetGrantCandidate(v:AssetObservationBinding):string{
 const owner=v.owner,origin=v.assetOrigin;if(typeof owner!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(owner)||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/u.test(origin))throw Error('asset_binding_invalid');
 let u:URL;try{u=new URL(origin);}catch{throw Error('asset_binding_invalid');}if(u.origin!==origin||u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw Error('asset_binding_invalid');
 return `
CREATE TABLE public.wcb_channel_asset_grant_candidate_v1 (
 operation_id uuid NOT NULL REFERENCES public.work_channel_operation(operation_id) ON DELETE RESTRICT,
 corp_id varchar(18) NOT NULL, channel_id integer NOT NULL, actor_id integer NOT NULL, author_revision integer NOT NULL,author_hash varchar(64) NOT NULL,
 attachment_index integer NOT NULL CHECK(attachment_index BETWEEN 0 AND 8),attachment_kind text NOT NULL CHECK(attachment_kind IN ('image','video','file','miniprogram')),
 source_ref text NOT NULL,attachment_id integer NOT NULL REFERENCES public.system_attachment(att_id) ON DELETE RESTRICT,
 object_key text NOT NULL,object_size integer NOT NULL,content_type text NOT NULL,transaction_id bigint NOT NULL,
 PRIMARY KEY(operation_id,attachment_index),CHECK(channel_id>0 AND actor_id>0 AND author_revision>0 AND attachment_id>0 AND object_size BETWEEN 1 AND 20971520 AND author_hash ~ '^[0-9a-f]{64}$' AND corp_id ~ '^[A-Za-z0-9_-]{1,18}$')
);
CREATE FUNCTION public.wcb_channel_asset_grant_guard_candidate_v1() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $g$
DECLARE o public.work_channel_operation%ROWTYPE;e public.wcl_accept_source_evidence_v1%ROWTYPE;r public.wcl_accept_reservation_v1%ROWTYPE;at public.system_attachment%ROWTYPE;arr jsonb;item jsonb;src text;path text;typ text;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'asset grant immutable' USING ERRCODE='23514';END IF;
 SELECT * INTO o FROM public.work_channel_operation WHERE operation_id=NEW.operation_id;
 SELECT * INTO e FROM public.wcl_accept_source_evidence_v1 WHERE operation_id=NEW.operation_id;
 SELECT * INTO r FROM public.wcl_accept_reservation_v1 WHERE operation_id=NEW.operation_id;
 IF o.operation_id IS NULL OR e.operation_id IS NULL OR r.operation_id IS NULL OR r.transaction_id IS DISTINCT FROM pg_catalog.txid_current() OR NEW.transaction_id IS DISTINCT FROM pg_catalog.txid_current() OR o.source IS DISTINCT FROM 'ADMIN' OR o.kind NOT IN ('CREATE','UPDATE') OR o.status IS DISTINCT FROM 'PENDING' OR o.actor_id IS NULL OR o.actor_id<1 THEN RAISE EXCEPTION 'asset grant source mismatch' USING ERRCODE='23514';END IF;
 PERFORM public.wcl_accept_evidence_check_v1(NEW.operation_id);
 arr:=(e.author_text::jsonb)->'author'->'welcome_words'->'attachments';
 IF (e.author_text::jsonb)->'author'->'welcome_type' IS DISTINCT FROM '0'::jsonb OR jsonb_typeof(arr) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'asset grant author mismatch' USING ERRCODE='23514';END IF;
 IF NEW.attachment_index>=jsonb_array_length(arr) THEN RAISE EXCEPTION 'asset grant index mismatch' USING ERRCODE='23514';END IF;
 item:=arr->NEW.attachment_index;typ:=item->>'msgtype';
 IF typ='image' THEN src:=item->'image'->>'pic_url'; ELSIF typ='miniprogram' THEN src:=item->'miniprogram'->>'pic_url';ELSIF typ='video' THEN src:=item->'video'->>'url';ELSIF typ='file' THEN src:=item->'file'->>'url';ELSE RAISE EXCEPTION 'asset grant type mismatch' USING ERRCODE='23514';END IF;
 IF left(src,length('${origin}'))='${origin}' THEN path:=substring(src FROM length('${origin}')+1);ELSE path:=src;END IF;
 SELECT * INTO at FROM public.system_attachment WHERE att_id=NEW.attachment_id FOR SHARE;
 IF src IS NULL OR path IS DISTINCT FROM '/api/assets/'||NEW.attachment_id::text OR at.att_id IS NULL OR at.type IS DISTINCT FROM 1 OR at.relation_id<>0 OR at.module_type<>1 OR at.image_type<>8 OR at.att_dir IS DISTINCT FROM path OR at.name !~ '^attachments/admin/1/[0-9]{4}/[0-9]{2}/[0-9a-f-]{36}[.](jpg|png|webp|gif|mp4)$'
  OR rtrim(at.att_size) !~ '^[1-9][0-9]{0,7}$' THEN RAISE EXCEPTION 'asset grant attachment mismatch' USING ERRCODE='23514';END IF;
 IF ROW(NEW.corp_id,NEW.channel_id,NEW.actor_id,NEW.author_revision,NEW.author_hash,NEW.attachment_kind,NEW.source_ref,NEW.object_key,NEW.object_size,NEW.content_type) IS DISTINCT FROM ROW(o.corp_id,o.channel_id,o.actor_id,o.author_revision,o.author_hash,typ,src,at.name,rtrim(at.att_size)::integer,rtrim(at.att_type)) THEN RAISE EXCEPTION 'asset grant identity mismatch' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $g$;
CREATE TRIGGER wcb_asset_grant_insert BEFORE INSERT ON public.wcb_channel_asset_grant_candidate_v1 FOR EACH ROW EXECUTE FUNCTION public.wcb_channel_asset_grant_guard_candidate_v1();
CREATE TRIGGER wcb_asset_grant_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_channel_asset_grant_candidate_v1 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_channel_asset_grant_guard_candidate_v1();
CREATE FUNCTION public.wcb_channel_asset_grant_capture_candidate_v1(p_operation_id uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $c$
DECLARE o public.work_channel_operation%ROWTYPE;e public.wcl_accept_source_evidence_v1%ROWTYPE;r public.wcl_accept_reservation_v1%ROWTYPE;arr jsonb;it jsonb;src text;path text;typ text;idx integer;aid bigint;at public.system_attachment%ROWTYPE;created integer:=0;skipped integer:=0;
BEGIN
 SELECT * INTO o FROM public.work_channel_operation WHERE operation_id=p_operation_id;SELECT * INTO e FROM public.wcl_accept_source_evidence_v1 WHERE operation_id=p_operation_id;SELECT * INTO r FROM public.wcl_accept_reservation_v1 WHERE operation_id=p_operation_id;
 IF o.operation_id IS NULL OR e.operation_id IS NULL OR r.operation_id IS NULL OR r.transaction_id IS DISTINCT FROM pg_catalog.txid_current() OR o.source IS DISTINCT FROM 'ADMIN' OR o.kind NOT IN ('CREATE','UPDATE') OR o.status IS DISTINCT FROM 'PENDING' THEN RAISE EXCEPTION 'asset grant operation mismatch' USING ERRCODE='23514';END IF;
 PERFORM public.wcl_accept_evidence_check_v1(p_operation_id);
 IF (e.author_text::jsonb)->'author'->'welcome_type'='0'::jsonb THEN
  arr:=(e.author_text::jsonb)->'author'->'welcome_words'->'attachments';IF jsonb_typeof(arr) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'asset grant invalid author' USING ERRCODE='23514';END IF;
  IF jsonb_array_length(arr)>9 THEN RAISE EXCEPTION 'asset grant invalid author' USING ERRCODE='23514';END IF;
  FOR idx IN 0..jsonb_array_length(arr)-1 LOOP
   it:=arr->idx;typ:=it->>'msgtype';src:=CASE typ WHEN 'image' THEN it->'image'->>'pic_url' WHEN 'miniprogram' THEN it->'miniprogram'->>'pic_url' WHEN 'video' THEN it->'video'->>'url' WHEN 'file' THEN it->'file'->>'url' ELSE NULL END;
   IF src IS NULL THEN CONTINUE;END IF;
   IF left(src,length('${origin}'))='${origin}' THEN path:=substring(src FROM length('${origin}')+1);ELSE path:=src;END IF;
   IF path !~ '^/api/assets/[1-9][0-9]{0,9}$' THEN skipped:=skipped+1;CONTINUE;END IF;
   aid:=substring(path FROM 13)::bigint;IF aid>2147483647 THEN skipped:=skipped+1;CONTINUE;END IF;
   SELECT * INTO at FROM public.system_attachment WHERE att_id=aid::integer FOR SHARE;
   IF at.att_id IS NULL OR at.type IS DISTINCT FROM 1 OR at.relation_id<>0 OR at.module_type<>1 OR at.image_type<>8 OR at.att_dir IS DISTINCT FROM path OR at.name !~ '^attachments/admin/1/[0-9]{4}/[0-9]{2}/[0-9a-f-]{36}[.](jpg|png|webp|gif|mp4)$' OR rtrim(at.att_size) !~ '^[1-9][0-9]{0,7}$' THEN skipped:=skipped+1;CONTINUE;END IF;
   IF rtrim(at.att_size)::bigint>20971520 THEN skipped:=skipped+1;CONTINUE;END IF;
   INSERT INTO public.wcb_channel_asset_grant_candidate_v1(operation_id,corp_id,channel_id,actor_id,author_revision,author_hash,attachment_index,attachment_kind,source_ref,attachment_id,object_key,object_size,content_type,transaction_id) VALUES(o.operation_id,o.corp_id,o.channel_id,o.actor_id,o.author_revision,o.author_hash,idx,typ,src,at.att_id,at.name,rtrim(at.att_size)::integer,rtrim(at.att_type),pg_catalog.txid_current());created:=created+1;
  END LOOP;
 END IF;
 RETURN jsonb_build_object('version',1,'kind','captured','operationId',p_operation_id::text,'created',created,'unavailable',skipped,'authorization','HOLD');
END $c$;
CREATE FUNCTION public.wcb_channel_asset_authorization_candidate_v1(p_hold_id uuid,p_index integer) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $r$
DECLARE obs jsonb;pin public.wcb_channel_hold_source_candidate_v1%ROWTYPE;g public.wcb_channel_asset_grant_candidate_v1%ROWTYPE;
BEGIN
 obs:=public.wcb_channel_asset_observe_candidate_v1(p_hold_id,p_index);
 IF obs->>'kind'='unavailable' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','asset_unavailable','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 IF obs->>'kind' IS DISTINCT FROM 'observed' OR obs->'holdId' IS DISTINCT FROM to_jsonb(p_hold_id::text) OR obs->'authorization' IS DISTINCT FROM '"HOLD"'::jsonb OR obs->'requiresTrustedTransactionVerification' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'asset observation mismatch' USING ERRCODE='23514';END IF;
 IF obs->>'origin' IS DISTINCT FROM 'inline' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','inherited_uncommissioned','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 SELECT * INTO STRICT pin FROM public.wcb_channel_hold_source_candidate_v1 WHERE hold_id=p_hold_id;
 SELECT * INTO g FROM public.wcb_channel_asset_grant_candidate_v1 WHERE operation_id=pin.operation_id AND attachment_index=p_index;
 IF g.operation_id IS NULL THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','grant_missing','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 IF obs->'corpId' IS DISTINCT FROM to_jsonb(g.corp_id::text) OR obs->'authorHash' IS DISTINCT FROM to_jsonb(g.author_hash::text) OR obs->'sourceSnapshotHash' IS DISTINCT FROM to_jsonb(g.author_hash::text) OR obs->'attachmentKind' IS DISTINCT FROM to_jsonb(g.attachment_kind) OR obs->'sourceRef' IS DISTINCT FROM to_jsonb(g.source_ref) OR obs->'attachmentId' IS DISTINCT FROM to_jsonb(g.attachment_id) OR obs->'objectKey' IS DISTINCT FROM to_jsonb(g.object_key) OR obs->'size' IS DISTINCT FROM to_jsonb(g.object_size) OR obs->'contentType' IS DISTINCT FROM to_jsonb(g.content_type) OR pin.author_revision IS DISTINCT FROM g.author_revision OR pin.channel_id IS DISTINCT FROM g.channel_id THEN RAISE EXCEPTION 'asset authorization drift' USING ERRCODE='23514';END IF;
 RETURN jsonb_build_object('version',1,'kind','authorized','holdId',p_hold_id::text,'corpId',g.corp_id,'eventId',obs->'eventId','operationId',g.operation_id::text,'authorHash',g.author_hash,'origin','inline','sourceSnapshotHash',g.author_hash,'attachmentIndex',g.attachment_index,'attachmentKind',g.attachment_kind,'sourceRef',g.source_ref,'attachmentId',g.attachment_id,'authorization','HOLD','requiresTrustedTransactionVerification',true);
END $r$;
REVOKE ALL ON public.wcb_channel_asset_grant_candidate_v1 FROM PUBLIC;
REVOKE ALL ON FUNCTION public.wcb_channel_asset_grant_guard_candidate_v1(),public.wcb_channel_asset_grant_capture_candidate_v1(uuid),public.wcb_channel_asset_authorization_candidate_v1(uuid,integer) FROM PUBLIC;
ALTER TABLE public.wcb_channel_asset_grant_candidate_v1 OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_asset_grant_guard_candidate_v1() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_asset_grant_capture_candidate_v1(uuid) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_asset_authorization_candidate_v1(uuid,integer) OWNER TO "${owner}";
`;
}
