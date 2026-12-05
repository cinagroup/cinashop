import {oldWelcomeOwnerGuardBody} from './oldWelcomeOwnerGuard';
export interface WelcomeCrudBinding {database:string;databaseOid:number;login:string;loginOid:number;owner:string;ownerOid:number}
const ident=(x:string)=>{if(typeof x!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(x))throw Error('welcome_crud_binding_invalid');return x;};
const oid=(x:number)=>{if(!Number.isSafeInteger(x)||x<1||x>4294967295)throw Error('welcome_crud_binding_invalid');return x;};
/** Exact 0190 body with an early private tx capability branch. 0190 runtime and
 * 0191-94 propagated expectations MUST be regenerated; original old body is
 * included for byte comparison and rollback. This function is not an installer. */
export function patchWelcomeOwnerGuardV220(beforeBody:string,binding:WelcomeCrudBinding):string {
 ident(binding.database);oid(binding.databaseOid);ident(binding.login);oid(binding.loginOid);ident(binding.owner);oid(binding.ownerOid);
 if(beforeBody!==oldWelcomeOwnerGuardBody)throw Error('old_guard_body_mismatch');
 const anchor="BEGIN\n IF TG_OP IN('DELETE','TRUNCATE')";
 if(!oldWelcomeOwnerGuardBody.includes(anchor))throw Error('old_guard_anchor_mismatch');
 return oldWelcomeOwnerGuardBody.replace(anchor, `BEGIN
 IF TG_TABLE_NAME='work_callback_welcome_owner' THEN
  IF current_user='${binding.owner}' THEN
   IF public.wcb_welcome_owner_cap_v220(TG_OP,OLD,NEW) THEN
    IF TG_OP='DELETE' THEN RETURN OLD;END IF;
    RETURN NEW;
   END IF;
  END IF;
 END IF;
 IF TG_OP IN('DELETE','TRUNCATE')`);
}
export function renderWelcomeCrudCandidate(b:WelcomeCrudBinding):string {
 const db=ident(b.database),login=ident(b.login),owner=ident(b.owner),dbOid=oid(b.databaseOid),loginOid=oid(b.loginOid),ownerOid=oid(b.ownerOid);
 if(login===owner||loginOid===ownerOid)throw Error('welcome_crud_binding_invalid');
 const guard=patchWelcomeOwnerGuardV220(oldWelcomeOwnerGuardBody,b);
 return `
CREATE TABLE public.wcb_welcome_tx_cap_v220(txid bigint PRIMARY KEY,request_id uuid NOT NULL,operation text NOT NULL,welcome_id integer NOT NULL,corp_id text NOT NULL,old_revision integer NOT NULL);
CREATE TABLE public.wcb_welcome_receipt_v220(request_id uuid PRIMARY KEY,command_text text NOT NULL,command_hash text NOT NULL,operation text NOT NULL,corp_id text NOT NULL,actor_id integer NOT NULL,welcome_id integer NOT NULL,revision integer NOT NULL,owner_digest text NOT NULL,txid bigint NOT NULL);
CREATE TABLE public.wcb_welcome_tombstone_v220(welcome_id integer PRIMARY KEY,corp_id text NOT NULL,revision integer NOT NULL,owner_digest text NOT NULL,request_id uuid NOT NULL UNIQUE,txid bigint NOT NULL);
REVOKE ALL ON public.wcb_welcome_tx_cap_v220,public.wcb_welcome_receipt_v220,public.wcb_welcome_tombstone_v220 FROM PUBLIC;
ALTER TABLE public.wcb_welcome_tx_cap_v220 OWNER TO "${owner}";
ALTER TABLE public.wcb_welcome_receipt_v220 OWNER TO "${owner}";
ALTER TABLE public.wcb_welcome_tombstone_v220 OWNER TO "${owner}";
CREATE FUNCTION public.wcb_welcome_profile_v220() RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $profile$
BEGIN
 IF current_database()<>'${db}' OR (SELECT oid FROM pg_database WHERE datname=current_database())<>${dbOid}::oid OR session_user<>'${login}' OR current_user<>'${owner}' OR current_setting('role')<>'none' OR current_setting('transaction_isolation')<>'read committed' OR current_setting('transaction_read_only')<>'off' OR current_setting('session_replication_role')<>'origin' OR current_setting('server_version_num')::integer/10000<>16 OR current_setting('server_encoding')<>'UTF8'
 OR NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.oid=${loginOid}::oid AND r.rolname=session_user AND r.rolcanlogin AND NOT(r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR r.rolinherit) AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid))
 OR NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.oid=${ownerOid}::oid AND r.rolname=current_user AND NOT(r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR r.rolinherit) AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid))
 OR (SELECT setting::bigint NOT BETWEEN 1 AND 5000 FROM pg_settings WHERE name='statement_timeout') OR (SELECT setting::bigint NOT BETWEEN 1 AND 1000 FROM pg_settings WHERE name='lock_timeout') OR (SELECT setting::bigint NOT BETWEEN 1 AND 5000 FROM pg_settings WHERE name='idle_in_transaction_session_timeout') THEN RAISE EXCEPTION 'welcome profile invalid' USING ERRCODE='42501';END IF;
END $profile$;
CREATE FUNCTION public.wcb_welcome_owner_cap_v220(p_op text,p_old public.work_callback_welcome_owner,p_new public.work_callback_welcome_owner) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $cap$
DECLARE c public.wcb_welcome_tx_cap_v220%ROWTYPE;v_id integer;v_corp text;v_rev integer;v_oid oid;
BEGIN
 IF current_user<>'${owner}' OR session_user<>'${login}' OR current_setting('role')<>'none' OR current_setting('session_replication_role')<>'origin' OR p_op NOT IN ('INSERT','UPDATE','DELETE') THEN RETURN false;END IF;
 SELECT * INTO c FROM public.wcb_welcome_tx_cap_v220 WHERE txid=txid_current();IF c.txid IS NULL THEN RETURN false;END IF;
 IF p_op='DELETE' THEN v_id:=p_old.welcome_id;v_corp:=p_old.corp_id;v_rev:=p_old.revision;ELSE v_id:=p_new.welcome_id;v_corp:=p_new.corp_id;v_rev:=p_new.revision;END IF;
 IF c.welcome_id IS DISTINCT FROM v_id OR c.corp_id COLLATE "C" IS DISTINCT FROM v_corp COLLATE "C" THEN RETURN false;END IF;
 IF p_op='DELETE' THEN RETURN c.operation='delete' AND p_old.revision=c.old_revision;END IF;
 SELECT relowner INTO v_oid FROM pg_class WHERE oid='public.work_callback_welcome_owner'::regclass;
 IF p_new.maintenance_role_oid IS DISTINCT FROM v_oid OR NOT EXISTS(SELECT 1 FROM public.work_channel_statistics_scope q WHERE q.corp_id COLLATE "C"=c.corp_id COLLATE "C" AND q.retired_at=0 AND q.maintenance_role_oid=v_oid) OR p_new.pin_digest IS DISTINCT FROM public.wcb_welcome_digest_v0190(v_id) THEN RETURN false;END IF;
 IF p_op='INSERT' THEN RETURN c.operation='create' AND c.old_revision=0 AND v_rev=1;END IF;
 RETURN c.operation='update' AND p_old.revision=c.old_revision AND p_new.revision=p_old.revision+1 AND ROW(p_new.welcome_id,p_new.created_at,p_new.maintenance_role_oid,p_new.corp_id) IS NOT DISTINCT FROM ROW(p_old.welcome_id,p_old.created_at,p_old.maintenance_role_oid,p_old.corp_id) AND p_new.updated_at>=p_old.updated_at;
END $cap$;
CREATE OR REPLACE FUNCTION public.wcb_client_row_guard_v0190() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $guard$${guard}$guard$;
CREATE FUNCTION public.wcb_welcome_rows_guard_v220() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $rows$
DECLARE c public.wcb_welcome_tx_cap_v220%ROWTYPE;v integer;
BEGIN
 IF TG_OP='TRUNCATE' OR current_user<>'${owner}' OR session_user<>'${login}' OR current_setting('role')<>'none' OR current_setting('session_replication_role')<>'origin' THEN RAISE EXCEPTION 'welcome write fenced' USING ERRCODE='42501';END IF;
 SELECT * INTO c FROM public.wcb_welcome_tx_cap_v220 WHERE txid=txid_current();
 IF TG_TABLE_NAME='work_welcome' THEN IF TG_OP='DELETE' THEN v:=OLD.id;ELSE v:=NEW.id;END IF; ELSE IF TG_OP='DELETE' THEN v:=OLD.welcome_id;ELSE v:=NEW.welcome_id;END IF;END IF;
 IF c.txid IS NULL OR c.welcome_id IS DISTINCT FROM v THEN RAISE EXCEPTION 'welcome write fenced' USING ERRCODE='42501';END IF;
 IF TG_OP='UPDATE' THEN
  IF TG_TABLE_NAME='work_welcome' THEN IF NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'welcome write fenced' USING ERRCODE='42501';END IF;
  ELSE IF NEW.welcome_id IS DISTINCT FROM OLD.welcome_id THEN RAISE EXCEPTION 'welcome write fenced' USING ERRCODE='42501';END IF;END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $rows$;
CREATE TRIGGER welcome_rows_v220 BEFORE INSERT OR UPDATE OR DELETE ON public.work_welcome FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_rows_guard_v220();
CREATE TRIGGER welcome_truncate_v220 BEFORE TRUNCATE ON public.work_welcome FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_welcome_rows_guard_v220();
CREATE TRIGGER welcome_relation_rows_v220 BEFORE INSERT OR UPDATE OR DELETE ON public.work_welcome_relation FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_rows_guard_v220();
CREATE TRIGGER welcome_relation_truncate_v220 BEFORE TRUNCATE ON public.work_welcome_relation FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_welcome_rows_guard_v220();
CREATE FUNCTION public.wcb_welcome_immutable_v220() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $immutable$ BEGIN RAISE EXCEPTION 'welcome evidence immutable' USING ERRCODE='23514';END $immutable$;
CREATE TRIGGER welcome_receipt_immutable_v220 BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_receipt_v220 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_welcome_immutable_v220();
CREATE TRIGGER welcome_tombstone_immutable_v220 BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_tombstone_v220 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_welcome_immutable_v220();
CREATE FUNCTION public.wcb_welcome_php_truthy_v220(v jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $truth$
 SELECT CASE jsonb_typeof(v) WHEN 'null' THEN false WHEN 'boolean' THEN v='true'::jsonb WHEN 'number' THEN v<>'0'::jsonb WHEN 'string' THEN v#>>'{}' NOT IN ('','0') WHEN 'array' THEN jsonb_array_length(v)>0 WHEN 'object' THEN v<>'{}'::jsonb ELSE false END
$truth$;
CREATE FUNCTION public.wcb_welcome_gates_v220(p_corp text) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $gates$
BEGIN
 PERFORM pg_advisory_xact_lock(731746,4);
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-channel-statistics-maintenance:v0188',0)) THEN RAISE EXCEPTION 'maintenance busy' USING ERRCODE='55P03';END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-worker-maintenance:v0189',0)) THEN RAISE EXCEPTION 'maintenance busy' USING ERRCODE='55P03';END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-client-maintenance:v0190',0)) THEN RAISE EXCEPTION 'maintenance busy' USING ERRCODE='55P03';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('work-channel-statistics:'||p_corp,0));
END $gates$;
CREATE FUNCTION public.wcb_welcome_read_v220(p_welcome integer,p_corp text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $read$
DECLARE w public.work_welcome%ROWTYPE;own public.work_callback_welcome_owner%ROWTYPE;users jsonb;attachments jsonb;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_welcome IS NULL OR p_welcome<1 OR p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' THEN RAISE EXCEPTION 'welcome reference invalid' USING ERRCODE='22023';END IF;
 PERFORM public.wcb_welcome_gates_v220(p_corp);
 SELECT * INTO own FROM public.work_callback_welcome_owner WHERE welcome_id=p_welcome FOR SHARE;
 SELECT * INTO w FROM public.work_welcome WHERE id=p_welcome FOR SHARE;
 IF own.welcome_id IS NULL OR w.id IS NULL OR w.delete_time IS NOT NULL OR own.corp_id COLLATE "C" IS DISTINCT FROM p_corp COLLATE "C" OR own.pin_digest IS DISTINCT FROM public.wcb_welcome_digest_v0190(p_welcome) OR EXISTS(SELECT 1 FROM public.wcb_welcome_tombstone_v220 WHERE welcome_id=p_welcome) THEN RAISE EXCEPTION 'welcome unavailable' USING ERRCODE='23514';END IF;
 IF w.attachments IS NULL THEN attachments:='null'::jsonb;
 ELSE
  IF (w.attachments IS JSON VALUE) IS DISTINCT FROM true THEN RAISE EXCEPTION 'welcome attachment unavailable' USING ERRCODE='23514';END IF;
  attachments:=w.attachments::jsonb;
 END IF;
 SELECT COALESCE(jsonb_agg(userid ORDER BY userid COLLATE "C",to_jsonb(r)::text COLLATE "C"),'[]'::jsonb) INTO users FROM public.work_welcome_relation r WHERE r.welcome_id=p_welcome;
 RETURN jsonb_build_object('version',1,'kind','welcome','welcomeId',p_welcome,'revision',own.revision,'ownerDigest',own.pin_digest,'data',jsonb_build_object('type',w.type,'content',w.content,'attachments',attachments,'userids',users,'sort',w.sort),'authorization','HOLD');
END $read$;
CREATE FUNCTION public.wcb_welcome_write_v220(p_command_text text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $write$
DECLARE c jsonb;d jsonb;v_op text;v_corp text;v_actor integer;v_id integer;v_rev integer;v_key uuid;v_now bigint;v_digest text;v_maint oid;v_old public.work_callback_welcome_owner%ROWTYPE;w public.work_welcome%ROWTYPE;prior public.wcb_welcome_receipt_v220%ROWTYPE;x jsonb;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_command_text IS NULL THEN RAISE EXCEPTION 'welcome command invalid' USING ERRCODE='22023';END IF;
 IF (p_command_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'welcome command invalid' USING ERRCODE='22023';END IF;
 c:=p_command_text::jsonb;
 IF NOT(c ?& ARRAY['version','operation','requestId','corpId','actorId','welcomeId','expectedRevision','data']) OR (SELECT count(*) FROM jsonb_object_keys(c))<>8 OR c->'version' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(c->'operation') IS DISTINCT FROM 'string' OR c->>'operation' NOT IN ('create','update','delete') OR jsonb_typeof(c->'corpId') IS DISTINCT FROM 'string' OR COALESCE(c->>'corpId','') !~ '^[A-Za-z0-9_-]{1,18}$' OR jsonb_typeof(c->'requestId') IS DISTINCT FROM 'string' OR COALESCE(c->>'requestId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'welcome command invalid' USING ERRCODE='22023';END IF;
 IF jsonb_typeof(c->'actorId') IS DISTINCT FROM 'number' OR COALESCE(c->>'actorId','') !~ '^[1-9][0-9]{0,9}$' OR jsonb_typeof(c->'welcomeId') IS DISTINCT FROM 'number' OR COALESCE(c->>'welcomeId','') !~ '^(0|[1-9][0-9]{0,9})$' OR jsonb_typeof(c->'expectedRevision') IS DISTINCT FROM 'number' OR COALESCE(c->>'expectedRevision','') !~ '^(0|[1-9][0-9]{0,9})$' THEN RAISE EXCEPTION 'welcome command invalid' USING ERRCODE='22023';END IF;
 IF (c->>'actorId')::bigint>2147483647 OR (c->>'welcomeId')::bigint>2147483647 OR (c->>'expectedRevision')::bigint>2147483646 THEN RAISE EXCEPTION 'welcome command invalid' USING ERRCODE='22023';END IF;
 v_op:=c->>'operation';v_corp:=c->>'corpId';v_actor:=(c->>'actorId')::integer;v_id:=(c->>'welcomeId')::integer;v_rev:=(c->>'expectedRevision')::integer;v_key:=(c->>'requestId')::uuid;d:=c->'data';
 IF (v_op='create' AND (v_id<>0 OR v_rev<>0)) OR (v_op<>'create' AND (v_id=0 OR v_rev=0)) THEN RAISE EXCEPTION 'welcome command invalid' USING ERRCODE='22023';END IF;
 IF v_op='delete' THEN IF d IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'welcome command invalid' USING ERRCODE='22023';END IF;
 ELSE
  IF jsonb_typeof(d) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'welcome command invalid' USING ERRCODE='22023';END IF;
  IF NOT(d ?& ARRAY['type','content','attachments','userids','sort']) OR (SELECT count(*) FROM jsonb_object_keys(d))<>5 OR jsonb_typeof(d->'type') IS DISTINCT FROM 'number' OR COALESCE(d->>'type','') !~ '^-?(0|[1-9][0-9]{0,4})$' OR jsonb_typeof(d->'content') IS DISTINCT FROM 'string' OR d->>'content' IN ('','0') OR octet_length(d->>'content')>3000 OR COALESCE(jsonb_typeof(d->'attachments'),'') NOT IN ('array','object') OR jsonb_typeof(d->'userids') IS DISTINCT FROM 'array' OR jsonb_typeof(d->'sort') IS DISTINCT FROM 'number' OR COALESCE(d->>'sort','') !~ '^-?(0|[1-9][0-9]{0,9})$' THEN RAISE EXCEPTION 'welcome command invalid' USING ERRCODE='22023';END IF;
  IF (d->>'sort')::bigint NOT BETWEEN -2147483648 AND 2147483647 OR (d->>'type')::bigint NOT BETWEEN -32768 AND 32767 OR (d->'type'='1'::jsonb AND jsonb_array_length(d->'userids')=0) THEN RAISE EXCEPTION 'welcome command invalid' USING ERRCODE='22023';END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(d->'userids') LOOP IF jsonb_typeof(x) IS DISTINCT FROM 'string' OR char_length(x#>>'{}') NOT BETWEEN 0 AND 64 THEN RAISE EXCEPTION 'welcome member invalid' USING ERRCODE='22023';END IF;END LOOP;
  FOR x IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(d->'attachments')='array' THEN d->'attachments' ELSE '[]'::jsonb END) UNION ALL SELECT value FROM jsonb_each(CASE WHEN jsonb_typeof(d->'attachments')='object' THEN d->'attachments' ELSE '{}'::jsonb END) LOOP
   IF x->>'msgtype'='image' AND NOT public.wcb_welcome_php_truthy_v220(x->'image'->'pic_url') THEN RAISE EXCEPTION 'welcome image invalid' USING ERRCODE='22023';END IF;
   IF x->>'msgtype'='link' AND (NOT public.wcb_welcome_php_truthy_v220(x->'link'->'title') OR NOT public.wcb_welcome_php_truthy_v220(x->'link'->'url')) THEN RAISE EXCEPTION 'welcome link invalid' USING ERRCODE='22023';END IF;
   IF x->>'msgtype'='miniprogram' AND (NOT public.wcb_welcome_php_truthy_v220(x->'miniprogram'->'title') OR NOT public.wcb_welcome_php_truthy_v220(x->'miniprogram'->'appid') OR NOT public.wcb_welcome_php_truthy_v220(x->'miniprogram'->'page') OR NOT public.wcb_welcome_php_truthy_v220(x->'miniprogram'->'pic_url')) THEN RAISE EXCEPTION 'welcome miniprogram invalid' USING ERRCODE='22023';END IF;
   IF x->>'msgtype'='video' AND NOT public.wcb_welcome_php_truthy_v220(x->'video'->'url') THEN RAISE EXCEPTION 'welcome video invalid' USING ERRCODE='22023';END IF;
   IF x->>'msgtype'='file' AND NOT public.wcb_welcome_php_truthy_v220(x->'file'->'url') THEN RAISE EXCEPTION 'welcome file invalid' USING ERRCODE='22023';END IF;
  END LOOP;
 END IF;
 PERFORM public.wcb_welcome_gates_v220(v_corp);
 SELECT * INTO prior FROM public.wcb_welcome_receipt_v220 WHERE request_id=v_key;
 IF prior.request_id IS NOT NULL THEN
  IF prior.command_text IS DISTINCT FROM p_command_text OR prior.command_hash IS DISTINCT FROM encode(sha256(convert_to(p_command_text,'UTF8')),'hex') THEN RAISE EXCEPTION 'welcome request conflict' USING ERRCODE='23514';END IF;
  RETURN jsonb_build_object('version',1,'kind','replayed','operation',prior.operation,'requestId',v_key::text,'welcomeId',prior.welcome_id,'revision',prior.revision,'ownerDigest',prior.owner_digest,'authorization','HOLD');
 END IF;
 SELECT q.maintenance_role_oid INTO v_maint FROM public.work_channel_statistics_scope q WHERE q.corp_id COLLATE "C"=v_corp COLLATE "C" AND q.retired_at=0 FOR SHARE;
 IF v_maint IS NULL OR v_maint IS DISTINCT FROM (SELECT relowner FROM pg_class WHERE oid='public.work_callback_welcome_owner'::regclass) THEN RAISE EXCEPTION 'welcome scope unavailable' USING ERRCODE='23514';END IF;
 v_now:=floor(extract(epoch FROM clock_timestamp()))::bigint;IF v_now NOT BETWEEN 1 AND 2147483647 THEN RAISE EXCEPTION 'welcome clock invalid' USING ERRCODE='22008';END IF;
 IF v_op='create' THEN
  v_id:=nextval(pg_get_serial_sequence('public.work_welcome','id'))::integer;
  IF EXISTS(SELECT 1 FROM public.wcb_welcome_tombstone_v220 WHERE welcome_id=v_id) OR EXISTS(SELECT 1 FROM public.work_welcome WHERE id=v_id) OR EXISTS(SELECT 1 FROM public.work_callback_welcome_owner WHERE welcome_id=v_id) THEN RAISE EXCEPTION 'welcome id unavailable' USING ERRCODE='23514';END IF;
 ELSE
  SELECT * INTO v_old FROM public.work_callback_welcome_owner WHERE welcome_id=v_id FOR UPDATE;
  SELECT * INTO w FROM public.work_welcome WHERE id=v_id FOR UPDATE;
  IF v_old.welcome_id IS NULL OR w.id IS NULL OR w.delete_time IS NOT NULL OR v_old.corp_id COLLATE "C" IS DISTINCT FROM v_corp COLLATE "C" OR v_old.revision IS DISTINCT FROM v_rev OR v_old.pin_digest IS DISTINCT FROM public.wcb_welcome_digest_v0190(v_id) OR EXISTS(SELECT 1 FROM public.wcb_welcome_tombstone_v220 WHERE welcome_id=v_id) THEN RAISE EXCEPTION 'welcome source unavailable' USING ERRCODE='23514';END IF;
 END IF;
 INSERT INTO public.wcb_welcome_tx_cap_v220 VALUES(txid_current(),v_key,v_op,v_id,v_corp,v_rev);
 IF v_op='delete' THEN
  v_digest:=v_old.pin_digest;
  INSERT INTO public.wcb_welcome_tombstone_v220 VALUES(v_id,v_corp,v_rev+1,v_digest,v_key,txid_current());
  DELETE FROM public.work_welcome_relation WHERE welcome_id=v_id;
  DELETE FROM public.work_callback_welcome_owner WHERE welcome_id=v_id;
  DELETE FROM public.work_welcome WHERE id=v_id;
 ELSE
  IF v_op='create' THEN INSERT INTO public.work_welcome(id,type,content,attachments,sort,create_time,update_time,delete_time) VALUES(v_id,(d->>'type')::smallint,d->>'content',(d->'attachments')::text,(d->>'sort')::integer,v_now::integer,v_now::integer,NULL);
  ELSE UPDATE public.work_welcome SET type=(d->>'type')::smallint,content=d->>'content',attachments=(d->'attachments')::text,sort=(d->>'sort')::integer,update_time=v_now::integer WHERE id=v_id;
   DELETE FROM public.work_welcome_relation WHERE welcome_id=v_id;
  END IF;
  INSERT INTO public.work_welcome_relation(welcome_id,userid) SELECT v_id,x.value FROM jsonb_array_elements_text(d->'userids') WITH ORDINALITY AS x(value,position) ORDER BY x.position;
  v_digest:=public.wcb_welcome_digest_v0190(v_id);
  IF v_op='create' THEN INSERT INTO public.work_callback_welcome_owner VALUES(v_id,v_corp,v_digest,1,v_maint,v_now::integer,v_now::integer);
  ELSE UPDATE public.work_callback_welcome_owner SET pin_digest=v_digest,revision=v_rev+1,updated_at=greatest(v_now::integer,updated_at) WHERE welcome_id=v_id;END IF;
 END IF;
 INSERT INTO public.wcb_welcome_receipt_v220 VALUES(v_key,p_command_text,encode(sha256(convert_to(p_command_text,'UTF8')),'hex'),v_op,v_corp,v_actor,v_id,v_rev+1,v_digest,txid_current());
 DELETE FROM public.wcb_welcome_tx_cap_v220 WHERE txid=txid_current();
 RETURN jsonb_build_object('version',1,'kind','written','operation',v_op,'requestId',v_key::text,'welcomeId',v_id,'revision',v_rev+1,'ownerDigest',v_digest,'authorization','HOLD');
END $write$;
CREATE FUNCTION public.wcb_welcome_close_v220() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $close$
DECLARE r public.wcb_welcome_receipt_v220%ROWTYPE;w public.work_welcome%ROWTYPE;o public.work_callback_welcome_owner%ROWTYPE;t public.wcb_welcome_tombstone_v220%ROWTYPE;cmd jsonb;actual jsonb;desired jsonb;
BEGIN
 SELECT * INTO STRICT r FROM public.wcb_welcome_receipt_v220 WHERE request_id=NEW.request_id;
 IF r.txid IS DISTINCT FROM txid_current() OR EXISTS(SELECT 1 FROM public.wcb_welcome_tx_cap_v220 WHERE txid=txid_current()) OR r.command_hash IS DISTINCT FROM encode(sha256(convert_to(r.command_text,'UTF8')),'hex') THEN RAISE EXCEPTION 'welcome closure mismatch' USING ERRCODE='23514';END IF;
 IF (r.command_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'welcome closure invalid' USING ERRCODE='23514';END IF;
 cmd:=r.command_text::jsonb;
 IF cmd->'requestId' IS DISTINCT FROM to_jsonb(r.request_id::text) OR cmd->'operation' IS DISTINCT FROM to_jsonb(r.operation) OR cmd->'corpId' IS DISTINCT FROM to_jsonb(r.corp_id) OR cmd->'actorId' IS DISTINCT FROM to_jsonb(r.actor_id) OR (cmd->>'expectedRevision')::integer+1 IS DISTINCT FROM r.revision THEN RAISE EXCEPTION 'welcome closure mismatch' USING ERRCODE='23514';END IF;
 SELECT * INTO w FROM public.work_welcome WHERE id=r.welcome_id;
 SELECT * INTO o FROM public.work_callback_welcome_owner WHERE welcome_id=r.welcome_id;
 SELECT * INTO t FROM public.wcb_welcome_tombstone_v220 WHERE welcome_id=r.welcome_id;
 IF r.operation='delete' THEN
  IF w.id IS NOT NULL OR o.welcome_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.work_welcome_relation WHERE welcome_id=r.welcome_id) OR t.welcome_id IS NULL OR ROW(t.corp_id,t.revision,t.owner_digest,t.request_id,t.txid) IS DISTINCT FROM ROW(r.corp_id,r.revision,r.owner_digest,r.request_id,r.txid) THEN RAISE EXCEPTION 'welcome deletion closure mismatch' USING ERRCODE='23514';END IF;
 ELSE
  IF w.id IS NULL OR o.welcome_id IS NULL OR t.welcome_id IS NOT NULL OR o.corp_id COLLATE "C" IS DISTINCT FROM r.corp_id COLLATE "C" OR o.revision IS DISTINCT FROM r.revision OR o.pin_digest IS DISTINCT FROM r.owner_digest OR o.pin_digest IS DISTINCT FROM public.wcb_welcome_digest_v0190(r.welcome_id) OR w.delete_time IS NOT NULL OR to_jsonb(w.type) IS DISTINCT FROM cmd->'data'->'type' OR to_jsonb(w.content) IS DISTINCT FROM cmd->'data'->'content' OR w.attachments::jsonb IS DISTINCT FROM cmd->'data'->'attachments' OR to_jsonb(w.sort) IS DISTINCT FROM cmd->'data'->'sort' THEN RAISE EXCEPTION 'welcome source closure mismatch' USING ERRCODE='23514';END IF;
  SELECT COALESCE(jsonb_agg(userid ORDER BY userid COLLATE "C"),'[]'::jsonb) INTO actual FROM public.work_welcome_relation WHERE welcome_id=r.welcome_id;
  SELECT COALESCE(jsonb_agg(x.value ORDER BY (x.value#>>'{}') COLLATE "C"),'[]'::jsonb) INTO desired FROM jsonb_array_elements(cmd->'data'->'userids') x(value);
  IF actual IS DISTINCT FROM desired THEN RAISE EXCEPTION 'welcome relations closure mismatch' USING ERRCODE='23514';END IF;
 END IF;
 RETURN NULL;
END $close$;
CREATE CONSTRAINT TRIGGER welcome_receipt_close_v220 AFTER INSERT ON public.wcb_welcome_receipt_v220 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_close_v220();
CREATE CONSTRAINT TRIGGER welcome_tombstone_close_v220 AFTER INSERT ON public.wcb_welcome_tombstone_v220 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_close_v220();
REVOKE ALL ON FUNCTION public.wcb_welcome_profile_v220(),public.wcb_welcome_owner_cap_v220(text,public.work_callback_welcome_owner,public.work_callback_welcome_owner),public.wcb_welcome_rows_guard_v220(),public.wcb_welcome_immutable_v220(),public.wcb_welcome_php_truthy_v220(jsonb),public.wcb_welcome_gates_v220(text),public.wcb_welcome_read_v220(integer,text),public.wcb_welcome_write_v220(text),public.wcb_welcome_close_v220() FROM PUBLIC;
ALTER FUNCTION public.wcb_welcome_profile_v220() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_owner_cap_v220(text,public.work_callback_welcome_owner,public.work_callback_welcome_owner) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_rows_guard_v220() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_immutable_v220() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_php_truthy_v220(jsonb) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_gates_v220(text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_read_v220(integer,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_write_v220(text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_close_v220() OWNER TO "${owner}";

`;
}
