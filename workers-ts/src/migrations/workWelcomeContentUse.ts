/** Source-only, authenticated gateway authorizes use of an already-owned revision. */
export interface WelcomeContentBinding {owner:string;assetOrigin:string}
export function renderWelcomeContentUseCandidate(v:WelcomeContentBinding):string {
 const {owner,assetOrigin:origin}=v;
 if(typeof owner!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(owner)||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/u.test(origin))throw Error('welcome_content_binding_invalid');
 let u:URL;try{u=new URL(origin);}catch{throw Error('welcome_content_binding_invalid');}if(u.origin!==origin||u.pathname!=='/'||u.username||u.password||u.search||u.hash)throw Error('welcome_content_binding_invalid');
 return `
CREATE TABLE public.wcb_welcome_content_source_v219 (
 welcome_id integer NOT NULL,revision integer NOT NULL,corp_id varchar(18) NOT NULL,actor_id integer NOT NULL,pin_digest text NOT NULL,transaction_id bigint NOT NULL,
 PRIMARY KEY(welcome_id,revision),CHECK(welcome_id>0 AND revision>0 AND actor_id>0 AND corp_id ~ '^[A-Za-z0-9_-]{1,18}$' AND pin_digest ~ '^[0-9a-f]{64}$')
);
CREATE TABLE public.wcb_welcome_content_bundle_v219 (
 welcome_id integer NOT NULL,revision integer NOT NULL,bundle_text text NOT NULL CHECK(octet_length(bundle_text) BETWEEN 1 AND 65536),bundle_hash text NOT NULL CHECK(bundle_hash ~ '^[0-9a-f]{64}$'),item_count integer NOT NULL CHECK(item_count BETWEEN 0 AND 9),transaction_id bigint NOT NULL,
 PRIMARY KEY(welcome_id,revision),FOREIGN KEY(welcome_id,revision) REFERENCES public.wcb_welcome_content_source_v219(welcome_id,revision) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE public.wcb_welcome_content_grant_v219 (
 welcome_id integer NOT NULL,revision integer NOT NULL,attachment_index integer NOT NULL CHECK(attachment_index BETWEEN 0 AND 8),attachment_kind text NOT NULL,source_ref text NOT NULL,attachment_id integer NOT NULL,object_key text NOT NULL,object_size integer NOT NULL,content_type text NOT NULL,asset_hash text NOT NULL CHECK(asset_hash ~ '^[0-9a-f]{64}$'),transaction_id bigint NOT NULL,
 PRIMARY KEY(welcome_id,revision,attachment_index),FOREIGN KEY(welcome_id,revision) REFERENCES public.wcb_welcome_content_bundle_v219(welcome_id,revision) DEFERRABLE INITIALLY DEFERRED
);
CREATE FUNCTION public.wcb_welcome_content_immutable_v219() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $i$ BEGIN RAISE EXCEPTION 'welcome content immutable' USING ERRCODE='23514';END $i$;
CREATE TRIGGER wc_source_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_content_source_v219 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_welcome_content_immutable_v219();
CREATE TRIGGER wc_bundle_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_content_bundle_v219 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_welcome_content_immutable_v219();
CREATE TRIGGER wc_grant_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_content_grant_v219 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_welcome_content_immutable_v219();
REVOKE ALL ON public.wcb_welcome_content_source_v219,public.wcb_welcome_content_bundle_v219,public.wcb_welcome_content_grant_v219 FROM PUBLIC;
ALTER TABLE public.wcb_welcome_content_source_v219 OWNER TO "${owner}";
ALTER TABLE public.wcb_welcome_content_bundle_v219 OWNER TO "${owner}";
ALTER TABLE public.wcb_welcome_content_grant_v219 OWNER TO "${owner}";
-- No authentication is inferred from p_actor or a digest. Only the fixed trusted
-- authenticated gateway, server-owned corp scope and both live checks may call.
CREATE FUNCTION public.wcb_welcome_content_pending_v219(p_welcome integer,p_revision integer,p_corp text,p_actor integer) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $pending$
DECLARE own public.work_callback_welcome_owner%ROWTYPE;w public.work_welcome%ROWTYPE;prior public.wcb_welcome_content_source_v219%ROWTYPE;arr jsonb;it jsonb;typ text;src text;path text;aid bigint;idx integer;a public.system_attachment%ROWTYPE;items jsonb:='[]'::jsonb;sz text;mime text;
BEGIN
 IF p_welcome IS NULL OR p_welcome<1 OR p_revision IS NULL OR p_revision<1 OR p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_actor IS NULL OR p_actor<1 THEN RAISE EXCEPTION 'welcome content reference invalid' USING ERRCODE='22023';END IF;
 SELECT * INTO own FROM public.work_callback_welcome_owner WHERE welcome_id=p_welcome FOR SHARE;
 SELECT * INTO w FROM public.work_welcome WHERE id=p_welcome FOR SHARE;
 IF own.welcome_id IS NULL OR w.id IS NULL OR w.delete_time IS NOT NULL OR own.revision IS DISTINCT FROM p_revision OR own.corp_id COLLATE "C" IS DISTINCT FROM p_corp COLLATE "C" OR own.pin_digest IS DISTINCT FROM public.wcb_welcome_digest_v0190(p_welcome) THEN RAISE EXCEPTION 'welcome content owner mismatch' USING ERRCODE='23514';END IF;
 IF w.attachments IS NULL OR octet_length(w.attachments)>65536 THEN RETURN jsonb_build_object('version',1,'kind','unavailable','welcomeId',p_welcome,'revision',p_revision,'reason','unsupported_source','authorization','HOLD');END IF;
 IF (w.attachments IS JSON ARRAY WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RETURN jsonb_build_object('version',1,'kind','unavailable','welcomeId',p_welcome,'revision',p_revision,'reason','unsupported_source','authorization','HOLD');END IF;
 arr:=w.attachments::jsonb;IF jsonb_array_length(arr)>9 THEN RETURN jsonb_build_object('version',1,'kind','unavailable','welcomeId',p_welcome,'revision',p_revision,'reason','unsupported_source','authorization','HOLD');END IF;
 FOR idx IN 0..jsonb_array_length(arr)-1 LOOP
  it:=arr->idx;typ:=it->>'msgtype';IF typ='link' THEN CONTINUE;END IF;
  IF typ IS NULL OR typ NOT IN ('image','video','file','miniprogram') THEN RETURN jsonb_build_object('version',1,'kind','unavailable','welcomeId',p_welcome,'revision',p_revision,'reason','unsupported_source','authorization','HOLD');END IF;
  src:=CASE typ WHEN 'image' THEN it->'image'->>'pic_url' WHEN 'miniprogram' THEN it->'miniprogram'->>'pic_url' WHEN 'video' THEN it->'video'->>'url' ELSE it->'file'->>'url' END;
  IF src IS NULL OR src='' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','welcomeId',p_welcome,'revision',p_revision,'reason','unsupported_source','authorization','HOLD');END IF;
  IF left(src,length('${origin}'))='${origin}' THEN path:=substring(src FROM length('${origin}')+1);ELSE path:=src;END IF;
  IF path !~ '^/api/assets/[1-9][0-9]{0,9}$' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','welcomeId',p_welcome,'revision',p_revision,'reason','unsupported_source','authorization','HOLD');END IF;
  aid:=substring(path FROM 13)::bigint;IF aid>2147483647 THEN RETURN jsonb_build_object('version',1,'kind','unavailable','welcomeId',p_welcome,'revision',p_revision,'reason','unsupported_source','authorization','HOLD');END IF;
  SELECT * INTO a FROM public.system_attachment WHERE att_id=aid::integer FOR SHARE;
  IF a.att_id IS NULL OR a.type IS DISTINCT FROM 1 OR a.relation_id IS DISTINCT FROM 0 OR a.module_type IS DISTINCT FROM 1 OR a.image_type IS DISTINCT FROM 8 OR a.att_dir IS DISTINCT FROM path OR a.name !~ '^attachments/admin/1/[0-9]{4}/[0-9]{2}/[0-9a-f-]{36}[.](jpg|png|webp|gif|mp4)$' THEN RAISE EXCEPTION 'welcome asset missing' USING ERRCODE='23514';END IF;
  sz:=rtrim(a.att_size);mime:=rtrim(a.att_type);
  IF sz !~ '^[1-9][0-9]{0,7}$' OR sz::bigint>20971520 OR mime !~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$' THEN RAISE EXCEPTION 'welcome asset invalid' USING ERRCODE='23514';END IF;
  items:=items||jsonb_build_array(jsonb_build_object('index',idx,'kind',typ,'sourceRef',src,'attachmentId',a.att_id,'objectKey',a.name,'size',sz::integer,'contentType',mime));
 END LOOP;
 SELECT * INTO prior FROM public.wcb_welcome_content_source_v219 WHERE welcome_id=p_welcome AND revision=p_revision;
 IF prior.welcome_id IS NULL THEN
  INSERT INTO public.wcb_welcome_content_source_v219 VALUES(p_welcome,p_revision,p_corp,p_actor,own.pin_digest,txid_current());
 ELSIF ROW(prior.corp_id,prior.actor_id,prior.pin_digest) IS DISTINCT FROM ROW(p_corp,p_actor,own.pin_digest) OR (prior.transaction_id IS DISTINCT FROM txid_current() AND NOT EXISTS(SELECT 1 FROM public.wcb_welcome_content_bundle_v219 WHERE welcome_id=p_welcome AND revision=p_revision)) THEN
  RAISE EXCEPTION 'welcome content source conflict' USING ERRCODE='23514';
 END IF;
 RETURN jsonb_build_object('version',1,'kind','pending','welcomeId',p_welcome,'revision',p_revision,'corpId',p_corp,'actorId',p_actor,'ownerDigest',own.pin_digest,'items',items,'authorization','HOLD');
END $pending$;
CREATE FUNCTION public.wcb_welcome_content_capture_v219(p_welcome integer,p_revision integer,p_bundle_text text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $capture$
DECLARE src public.wcb_welcome_content_source_v219%ROWTYPE;old public.wcb_welcome_content_bundle_v219%ROWTYPE;grant_row public.wcb_welcome_content_grant_v219%ROWTYPE;pending jsonb;b jsonb;its jsonb;it jsonb;meta jsonb;pieces text[]:=ARRAY[]::text[];expected text;pos integer;
BEGIN
 IF p_welcome IS NULL OR p_revision IS NULL OR p_bundle_text IS NULL OR octet_length(p_bundle_text)>65536 THEN RAISE EXCEPTION 'welcome content bundle invalid' USING ERRCODE='22023';END IF;
 IF (p_bundle_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'welcome content bundle invalid' USING ERRCODE='22023';END IF;
 b:=p_bundle_text::jsonb;
 IF NOT (b ?& ARRAY['version','welcomeId','revision','items']) OR (SELECT count(*) FROM jsonb_object_keys(b))<>4 OR b->'version' IS DISTINCT FROM '1'::jsonb OR b->'welcomeId' IS DISTINCT FROM to_jsonb(p_welcome) OR b->'revision' IS DISTINCT FROM to_jsonb(p_revision) OR jsonb_typeof(b->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'welcome content bundle invalid' USING ERRCODE='22023';END IF;
 its:=b->'items';IF jsonb_array_length(its)>9 THEN RAISE EXCEPTION 'welcome content bundle invalid' USING ERRCODE='22023';END IF;
 SELECT * INTO STRICT src FROM public.wcb_welcome_content_source_v219 WHERE welcome_id=p_welcome AND revision=p_revision;
 pending:=public.wcb_welcome_content_pending_v219(p_welcome,p_revision,src.corp_id,src.actor_id);
 IF pending->>'kind' IS DISTINCT FROM 'pending' OR pending->'ownerDigest' IS DISTINCT FROM to_jsonb(src.pin_digest) OR jsonb_array_length(its) IS DISTINCT FROM jsonb_array_length(pending->'items') THEN RAISE EXCEPTION 'welcome content source mismatch' USING ERRCODE='23514';END IF;
 FOR pos IN 0..jsonb_array_length(its)-1 LOOP
  it:=its->pos;IF jsonb_typeof(it) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'welcome content item invalid' USING ERRCODE='22023';END IF;
  IF NOT(it ?& ARRAY['index','assetHash']) OR (SELECT count(*) FROM jsonb_object_keys(it))<>2 OR jsonb_typeof(it->'index') IS DISTINCT FROM 'number' OR COALESCE(it->>'index','') !~ '^[0-8]$' OR jsonb_typeof(it->'assetHash') IS DISTINCT FROM 'string' OR COALESCE(it->>'assetHash','') !~ '^[0-9a-f]{64}$' OR it->'index' IS DISTINCT FROM pending->'items'->pos->'index' THEN RAISE EXCEPTION 'welcome content item invalid' USING ERRCODE='23514';END IF;
  pieces:=array_append(pieces,'{"index":'||(it->>'index')||',"assetHash":"'||(it->>'assetHash')||'"}');
 END LOOP;
 expected:='{"version":1,"welcomeId":'||p_welcome::text||',"revision":'||p_revision::text||',"items":['||array_to_string(pieces,',')||']}';
 IF p_bundle_text IS DISTINCT FROM expected THEN RAISE EXCEPTION 'welcome content bundle noncanonical' USING ERRCODE='23514';END IF;
 SELECT * INTO old FROM public.wcb_welcome_content_bundle_v219 WHERE welcome_id=p_welcome AND revision=p_revision;
 IF old.welcome_id IS NOT NULL THEN
  IF old.bundle_text IS DISTINCT FROM p_bundle_text OR old.bundle_hash IS DISTINCT FROM encode(sha256(convert_to(p_bundle_text,'UTF8')),'hex') OR old.transaction_id IS DISTINCT FROM src.transaction_id OR old.item_count IS DISTINCT FROM jsonb_array_length(its) OR (SELECT count(*) FROM public.wcb_welcome_content_grant_v219 WHERE welcome_id=p_welcome AND revision=p_revision)<>old.item_count THEN RAISE EXCEPTION 'welcome content bundle conflict' USING ERRCODE='23514';END IF;
  FOR pos IN 0..jsonb_array_length(its)-1 LOOP
   it:=its->pos;meta:=pending->'items'->pos;
   SELECT * INTO STRICT grant_row FROM public.wcb_welcome_content_grant_v219 WHERE welcome_id=p_welcome AND revision=p_revision AND attachment_index=(it->>'index')::integer;
   IF grant_row.transaction_id IS DISTINCT FROM src.transaction_id OR it->'assetHash' IS DISTINCT FROM to_jsonb(grant_row.asset_hash) OR meta->'kind' IS DISTINCT FROM to_jsonb(grant_row.attachment_kind) OR meta->'sourceRef' IS DISTINCT FROM to_jsonb(grant_row.source_ref) OR meta->'attachmentId' IS DISTINCT FROM to_jsonb(grant_row.attachment_id) OR meta->'objectKey' IS DISTINCT FROM to_jsonb(grant_row.object_key) OR meta->'size' IS DISTINCT FROM to_jsonb(grant_row.object_size) OR meta->'contentType' IS DISTINCT FROM to_jsonb(grant_row.content_type) THEN RAISE EXCEPTION 'welcome content replay source drift' USING ERRCODE='23514';END IF;
  END LOOP;
 ELSE
  IF src.transaction_id IS DISTINCT FROM txid_current() THEN RAISE EXCEPTION 'welcome content transaction mismatch' USING ERRCODE='23514';END IF;
  INSERT INTO public.wcb_welcome_content_bundle_v219 VALUES(p_welcome,p_revision,p_bundle_text,encode(sha256(convert_to(p_bundle_text,'UTF8')),'hex'),jsonb_array_length(its),txid_current());
  FOR pos IN 0..jsonb_array_length(its)-1 LOOP
   it:=its->pos;meta:=pending->'items'->pos;
   INSERT INTO public.wcb_welcome_content_grant_v219 VALUES(p_welcome,p_revision,(it->>'index')::integer,meta->>'kind',meta->>'sourceRef',(meta->>'attachmentId')::integer,meta->>'objectKey',(meta->>'size')::integer,meta->>'contentType',it->>'assetHash',txid_current());
  END LOOP;
 END IF;
 RETURN jsonb_build_object('version',1,'kind','captured','welcomeId',p_welcome,'revision',p_revision,'itemCount',jsonb_array_length(its),'authorization','HOLD');
END $capture$;
CREATE FUNCTION public.wcb_welcome_content_close_v219() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $close$
DECLARE src public.wcb_welcome_content_source_v219%ROWTYPE;b public.wcb_welcome_content_bundle_v219%ROWTYPE;g public.wcb_welcome_content_grant_v219%ROWTYPE;pending jsonb;doc jsonb;it jsonb;meta jsonb;pieces text[]:=ARRAY[]::text[];expected text;pos integer;
BEGIN
 SELECT * INTO STRICT src FROM public.wcb_welcome_content_source_v219 WHERE welcome_id=NEW.welcome_id AND revision=NEW.revision;
 SELECT * INTO STRICT b FROM public.wcb_welcome_content_bundle_v219 WHERE welcome_id=NEW.welcome_id AND revision=NEW.revision;
 pending:=public.wcb_welcome_content_pending_v219(src.welcome_id,src.revision,src.corp_id,src.actor_id);
 IF pending->>'kind' IS DISTINCT FROM 'pending' OR pending->'ownerDigest' IS DISTINCT FROM to_jsonb(src.pin_digest) OR src.transaction_id IS DISTINCT FROM txid_current() OR b.transaction_id IS DISTINCT FROM src.transaction_id OR b.bundle_hash IS DISTINCT FROM encode(sha256(convert_to(b.bundle_text,'UTF8')),'hex') OR b.item_count IS DISTINCT FROM jsonb_array_length(pending->'items') OR (SELECT count(*) FROM public.wcb_welcome_content_grant_v219 WHERE welcome_id=src.welcome_id AND revision=src.revision)<>b.item_count THEN RAISE EXCEPTION 'welcome content closure mismatch' USING ERRCODE='23514';END IF;
 IF (b.bundle_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'welcome content closure invalid' USING ERRCODE='23514';END IF;
 doc:=b.bundle_text::jsonb;
 IF NOT(doc ?& ARRAY['version','welcomeId','revision','items']) OR (SELECT count(*) FROM jsonb_object_keys(doc))<>4 OR doc->'version' IS DISTINCT FROM '1'::jsonb OR doc->'welcomeId' IS DISTINCT FROM to_jsonb(src.welcome_id) OR doc->'revision' IS DISTINCT FROM to_jsonb(src.revision) OR jsonb_typeof(doc->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'welcome content closure invalid' USING ERRCODE='23514';END IF;
 IF jsonb_array_length(doc->'items') IS DISTINCT FROM b.item_count THEN RAISE EXCEPTION 'welcome content closure invalid' USING ERRCODE='23514';END IF;
 FOR pos IN 0..b.item_count-1 LOOP
  it:=doc->'items'->pos;meta:=pending->'items'->pos;
  IF jsonb_typeof(it) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'welcome content closure invalid' USING ERRCODE='23514';END IF;
  IF NOT(it ?& ARRAY['index','assetHash']) OR (SELECT count(*) FROM jsonb_object_keys(it))<>2 OR jsonb_typeof(it->'index') IS DISTINCT FROM 'number' OR COALESCE(it->>'index','') !~ '^[0-8]$' OR jsonb_typeof(it->'assetHash') IS DISTINCT FROM 'string' OR COALESCE(it->>'assetHash','') !~ '^[0-9a-f]{64}$' OR it->'index' IS DISTINCT FROM meta->'index' THEN RAISE EXCEPTION 'welcome content closure invalid' USING ERRCODE='23514';END IF;
  SELECT * INTO STRICT g FROM public.wcb_welcome_content_grant_v219 WHERE welcome_id=src.welcome_id AND revision=src.revision AND attachment_index=(it->>'index')::integer;
  IF g.transaction_id IS DISTINCT FROM src.transaction_id OR it->'assetHash' IS DISTINCT FROM to_jsonb(g.asset_hash) OR meta->'kind' IS DISTINCT FROM to_jsonb(g.attachment_kind) OR meta->'sourceRef' IS DISTINCT FROM to_jsonb(g.source_ref) OR meta->'attachmentId' IS DISTINCT FROM to_jsonb(g.attachment_id) OR meta->'objectKey' IS DISTINCT FROM to_jsonb(g.object_key) OR meta->'size' IS DISTINCT FROM to_jsonb(g.object_size) OR meta->'contentType' IS DISTINCT FROM to_jsonb(g.content_type) THEN RAISE EXCEPTION 'welcome content closure mismatch' USING ERRCODE='23514';END IF;
  pieces:=array_append(pieces,'{"index":'||(it->>'index')||',"assetHash":"'||(it->>'assetHash')||'"}');
 END LOOP;
 expected:='{"version":1,"welcomeId":'||src.welcome_id::text||',"revision":'||src.revision::text||',"items":['||array_to_string(pieces,',')||']}';
 IF b.bundle_text IS DISTINCT FROM expected THEN RAISE EXCEPTION 'welcome content closure noncanonical' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $close$;
CREATE CONSTRAINT TRIGGER wc_source_close AFTER INSERT ON public.wcb_welcome_content_source_v219 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_content_close_v219();
CREATE CONSTRAINT TRIGGER wc_bundle_close AFTER INSERT ON public.wcb_welcome_content_bundle_v219 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_content_close_v219();
CREATE CONSTRAINT TRIGGER wc_grant_close AFTER INSERT ON public.wcb_welcome_content_grant_v219 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_content_close_v219();
-- Fixed consumer routing; neither branch returns a send permit.
CREATE FUNCTION public.wcb_channel_asset_content_authorization_v219(p_hold uuid,p_index integer) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $auth$
DECLARE author jsonb;doc jsonb;sel jsonb;obs jsonb;pin public.wcb_channel_hold_source_candidate_v1%ROWTYPE;src public.wcb_welcome_content_source_v219%ROWTYPE;b public.wcb_welcome_content_bundle_v219%ROWTYPE;g public.wcb_welcome_content_grant_v219%ROWTYPE;wid integer;rev integer;
BEGIN
 IF p_hold IS NULL OR p_index IS NULL OR p_index NOT BETWEEN 0 AND 8 THEN RAISE EXCEPTION 'welcome content reference invalid' USING ERRCODE='22023';END IF;
 author:=public.wcb_channel_welcome_author_candidate_v1(p_hold);
 IF author->>'kind'='unavailable' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'reason','asset_unavailable','authorization','HOLD');END IF;
 IF author->>'kind' IS DISTINCT FROM 'observed' OR author->'holdId' IS DISTINCT FROM to_jsonb(p_hold::text) OR author->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text) OR author->'requiresTrustedTransactionVerification' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(author->'authorText') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'welcome content author mismatch' USING ERRCODE='23514';END IF;
 IF (author->>'authorText' IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'welcome content author invalid' USING ERRCODE='23514';END IF;
 doc:=(author->>'authorText')::jsonb;
 IF doc->'author'->'welcome_type'='0'::jsonb THEN RETURN public.wcb_channel_asset_content_authorization_candidate_v218(p_hold,p_index);END IF;
 IF doc->'author'->'welcome_type' IS DISTINCT FROM '1'::jsonb THEN RAISE EXCEPTION 'welcome content author invalid' USING ERRCODE='23514';END IF;
 sel:=public.wcb_channel_inherited_selection_candidate_v1(p_hold);
 IF sel->>'kind'='unavailable' OR sel->>'branch'='none' OR sel->'selected'='null'::jsonb THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'reason','asset_unavailable','authorization','HOLD');END IF;
 IF sel->>'kind' IS DISTINCT FROM 'observed' OR sel->'origin' IS DISTINCT FROM to_jsonb('inherited'::text) OR sel->'holdId' IS DISTINCT FROM author->'holdId' OR sel->'corpId' IS DISTINCT FROM author->'corpId' OR sel->'eventId' IS DISTINCT FROM author->'eventId' OR sel->'authorHash' IS DISTINCT FROM author->'authorHash' OR sel->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text) OR sel->'requiresTrustedTransactionVerification' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(sel->'selected'->'id') IS DISTINCT FROM 'number' OR jsonb_typeof(sel->'selected'->'ownerRevision') IS DISTINCT FROM 'number' OR COALESCE(sel->'selected'->>'id','') !~ '^[1-9][0-9]{0,9}$' OR COALESCE(sel->'selected'->>'ownerRevision','') !~ '^[1-9][0-9]{0,9}$' THEN RAISE EXCEPTION 'welcome content selection mismatch' USING ERRCODE='23514';END IF;
 IF (sel->'selected'->>'id')::bigint>2147483647 OR (sel->'selected'->>'ownerRevision')::bigint>2147483647 THEN RAISE EXCEPTION 'welcome content selection invalid' USING ERRCODE='23514';END IF;
 wid:=(sel->'selected'->>'id')::integer;rev:=(sel->'selected'->>'ownerRevision')::integer;
 obs:=public.wcb_channel_asset_observe_candidate_v1(p_hold,p_index);
 IF obs->>'kind'='unavailable' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'reason','asset_unavailable','authorization','HOLD');END IF;
 IF obs->>'kind' IS DISTINCT FROM 'observed' OR obs->'holdId' IS DISTINCT FROM sel->'holdId' OR obs->'corpId' IS DISTINCT FROM sel->'corpId' OR obs->'eventId' IS DISTINCT FROM sel->'eventId' OR obs->'authorHash' IS DISTINCT FROM sel->'authorHash' OR obs->'origin' IS DISTINCT FROM sel->'origin' OR obs->'sourceSnapshotHash' IS DISTINCT FROM sel->'sourceSnapshotHash' OR obs->'attachmentIndex' IS DISTINCT FROM to_jsonb(p_index) OR obs->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text) OR obs->'requiresTrustedTransactionVerification' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'welcome content asset mismatch' USING ERRCODE='23514';END IF;
 SELECT * INTO STRICT pin FROM public.wcb_channel_hold_source_candidate_v1 WHERE hold_id=p_hold;
 SELECT * INTO src FROM public.wcb_welcome_content_source_v219 WHERE welcome_id=wid AND revision=rev;
 SELECT * INTO b FROM public.wcb_welcome_content_bundle_v219 WHERE welcome_id=wid AND revision=rev;
 SELECT * INTO g FROM public.wcb_welcome_content_grant_v219 WHERE welcome_id=wid AND revision=rev AND attachment_index=p_index;
 IF src.welcome_id IS NULL OR b.welcome_id IS NULL OR g.welcome_id IS NULL THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'reason','content_missing','authorization','HOLD');END IF;
 IF sel->'selected'->'ownerCorp' IS DISTINCT FROM to_jsonb(src.corp_id::text) OR sel->'selected'->'ownerDigest' IS DISTINCT FROM to_jsonb(src.pin_digest) OR sel->'selected'->'actualDigest' IS DISTINCT FROM to_jsonb(src.pin_digest) OR sel->'corpId' IS DISTINCT FROM to_jsonb(src.corp_id::text) OR pin.author_hash IS DISTINCT FROM sel->>'authorHash' OR b.transaction_id IS DISTINCT FROM src.transaction_id OR g.transaction_id IS DISTINCT FROM src.transaction_id OR b.bundle_hash IS DISTINCT FROM encode(sha256(convert_to(b.bundle_text,'UTF8')),'hex') OR obs->'attachmentKind' IS DISTINCT FROM to_jsonb(g.attachment_kind) OR obs->'sourceRef' IS DISTINCT FROM to_jsonb(g.source_ref) OR obs->'attachmentId' IS DISTINCT FROM to_jsonb(g.attachment_id) OR obs->'objectKey' IS DISTINCT FROM to_jsonb(g.object_key) OR obs->'size' IS DISTINCT FROM to_jsonb(g.object_size) OR obs->'contentType' IS DISTINCT FROM to_jsonb(g.content_type) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b.bundle_text::jsonb->'items') x(v) WHERE x.v->'index'=to_jsonb(p_index) AND x.v->'assetHash'=to_jsonb(g.asset_hash)) THEN RETURN jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold::text,'reason','content_mismatch','authorization','HOLD');END IF;
 RETURN jsonb_build_object('version',1,'kind','authorized','holdId',p_hold::text,'corpId',sel->'corpId','eventId',sel->'eventId','operationId',pin.operation_id::text,'authorHash',sel->'authorHash','origin','inherited','sourceSnapshotHash',sel->'sourceSnapshotHash','attachmentIndex',p_index,'attachmentKind',g.attachment_kind,'sourceRef',g.source_ref,'attachmentId',g.attachment_id,'assetHash',g.asset_hash,'authorization','HOLD','requiresTrustedTransactionVerification',true);
END $auth$;
REVOKE ALL ON FUNCTION public.wcb_welcome_content_immutable_v219(),public.wcb_welcome_content_pending_v219(integer,integer,text,integer),public.wcb_welcome_content_capture_v219(integer,integer,text),public.wcb_welcome_content_close_v219(),public.wcb_channel_asset_content_authorization_v219(uuid,integer) FROM PUBLIC;
ALTER FUNCTION public.wcb_welcome_content_immutable_v219() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_content_pending_v219(integer,integer,text,integer) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_content_capture_v219(integer,integer,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_content_close_v219() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_asset_content_authorization_v219(uuid,integer) OWNER TO "${owner}";
`;
}
