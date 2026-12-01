/** Uninstalled source. The trusted HTTP gateway derives wireText from its actual
 * request. The database validates its structural binding and hashes its bytes;
 * neither fingerprint nor actor number authenticates a human or raw HTTP. */
export function renderWelcomeOutcomeCandidate(owner:string):string {
 if(typeof owner!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(owner))throw Error('welcome_outcome_owner_invalid');
 return `
CREATE TABLE public.wcb_welcome_wire_v225(request_id uuid PRIMARY KEY REFERENCES public.wcb_welcome_receipt_v220(request_id),corp_id text NOT NULL,actor_id integer NOT NULL,actor_credential text NOT NULL CHECK(actor_credential ~ '^[0-9a-f]{64}$'),fingerprint text NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),txid bigint NOT NULL);
REVOKE ALL ON public.wcb_welcome_wire_v225 FROM PUBLIC;
ALTER TABLE public.wcb_welcome_wire_v225 OWNER TO "${owner}";
CREATE TRIGGER welcome_wire_immutable_v225 BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_welcome_wire_v225 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_welcome_immutable_v220();
CREATE FUNCTION public.wcb_welcome_wire_close_v225() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $close$
DECLARE r public.wcb_welcome_receipt_v220%ROWTYPE;w public.wcb_welcome_wire_v225%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.wcb_welcome_receipt_v220 WHERE request_id=NEW.request_id;
 SELECT * INTO w FROM public.wcb_welcome_wire_v225 WHERE request_id=NEW.request_id;
 IF r.request_id IS NULL OR w.request_id IS NULL OR r.txid IS DISTINCT FROM txid_current() OR w.txid IS DISTINCT FROM txid_current() OR r.actor_id IS DISTINCT FROM w.actor_id OR r.corp_id COLLATE "C" IS DISTINCT FROM w.corp_id COLLATE "C" THEN RAISE EXCEPTION 'welcome wire closure invalid' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $close$;
CREATE CONSTRAINT TRIGGER welcome_wire_receipt_close_v225 AFTER INSERT ON public.wcb_welcome_receipt_v220 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_wire_close_v225();
CREATE CONSTRAINT TRIGGER welcome_wire_close_v225 AFTER INSERT ON public.wcb_welcome_wire_v225 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_wire_close_v225();
CREATE FUNCTION public.wcb_welcome_write_v225(p_command_text text,p_wire_text text,p_actor_credential text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $write$
DECLARE c jsonb;w jsonb;r jsonb;prior public.wcb_welcome_wire_v225%ROWTYPE;v_hash text;v_key uuid;v_actor integer;v_corp text;v_op text;v_id integer;v_rev integer;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_command_text IS NULL OR p_wire_text IS NULL OR p_actor_credential IS NULL OR p_actor_credential !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'welcome wire invalid' USING ERRCODE='22023';END IF;
 IF (p_command_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true OR (p_wire_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'welcome wire invalid' USING ERRCODE='22023';END IF;
 c:=p_command_text::jsonb;w:=p_wire_text::jsonb;
 IF (SELECT count(*) FROM jsonb_object_keys(w))<>6 OR NOT (w ?& ARRAY['version','method','path','context','ifMatch','body']) OR w->'version' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(w->'method') IS DISTINCT FROM 'string' OR jsonb_typeof(w->'path') IS DISTINCT FROM 'string' OR jsonb_typeof(w->'context') IS DISTINCT FROM 'string' OR (w->>'context') !~ '^"[0-9a-f]{64}"$' THEN RAISE EXCEPTION 'welcome wire invalid' USING ERRCODE='22023';END IF;
 -- v220 enforces the command itself, acquires the shared lock order and inserts
 -- a fresh receipt or returns its exact historical replay. Any later failure
 -- rolls back the entire transaction, including a newly inserted receipt.
 r:=public.wcb_welcome_write_v220(p_command_text);
 v_op:=c->>'operation';v_key:=(c->>'requestId')::uuid;v_actor:=(c->>'actorId')::integer;v_corp:=c->>'corpId';v_id:=(c->>'welcomeId')::integer;v_rev:=(c->>'expectedRevision')::integer;
 IF (v_op='create' AND (w->'method' IS DISTINCT FROM to_jsonb('POST'::text) OR w->'path' IS DISTINCT FROM to_jsonb('/work/welcome'::text) OR w->'ifMatch' IS DISTINCT FROM 'null'::jsonb OR jsonb_typeof(w->'body') IS DISTINCT FROM 'string')) OR
 (v_op='update' AND (w->'method' IS DISTINCT FROM to_jsonb('PUT'::text) OR w->'path' IS DISTINCT FROM to_jsonb('/work/welcome/'||v_id::text) OR w->'ifMatch' IS DISTINCT FROM to_jsonb('"'||v_rev::text||'"') OR jsonb_typeof(w->'body') IS DISTINCT FROM 'string')) OR
 (v_op='delete' AND (w->'method' IS DISTINCT FROM to_jsonb('DELETE'::text) OR w->'path' IS DISTINCT FROM to_jsonb('/work/welcome/'||v_id::text) OR w->'ifMatch' IS DISTINCT FROM to_jsonb('"'||v_rev::text||'"') OR w->'body' IS DISTINCT FROM 'null'::jsonb)) OR v_op NOT IN ('create','update','delete') THEN RAISE EXCEPTION 'welcome wire mismatch' USING ERRCODE='23514';END IF;
 v_hash:=encode(sha256(convert_to('cinashop.welcome.wire.v225'||chr(10)||p_wire_text,'UTF8')),'hex');
 SELECT * INTO prior FROM public.wcb_welcome_wire_v225 WHERE request_id=v_key;
 IF r->>'kind'='written' THEN
  IF prior.request_id IS NOT NULL THEN RAISE EXCEPTION 'welcome wire conflict' USING ERRCODE='23514';END IF;
  INSERT INTO public.wcb_welcome_wire_v225(request_id,corp_id,actor_id,actor_credential,fingerprint,txid) VALUES(v_key,v_corp,v_actor,p_actor_credential,v_hash,txid_current());
 ELSIF r->>'kind'='replayed' THEN
  IF prior.request_id IS NULL OR prior.fingerprint IS DISTINCT FROM v_hash OR prior.actor_id IS DISTINCT FROM v_actor OR prior.actor_credential COLLATE "C" IS DISTINCT FROM p_actor_credential COLLATE "C" OR prior.corp_id COLLATE "C" IS DISTINCT FROM v_corp COLLATE "C" THEN RAISE EXCEPTION 'welcome wire conflict or legacy receipt' USING ERRCODE='23514';END IF;
 ELSE RAISE EXCEPTION 'welcome write receipt invalid' USING ERRCODE='23514';END IF;
 RETURN r;
END $write$;
CREATE FUNCTION public.wcb_welcome_outcome_v225(p_corp text,p_request_id text,p_actor_id integer,p_fingerprint text,p_actor_credential text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $outcome$
DECLARE r public.wcb_welcome_receipt_v220%ROWTYPE;w public.wcb_welcome_wire_v225%ROWTYPE;outcome jsonb;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_actor_id IS NULL OR p_actor_id<1 OR p_request_id IS NULL OR p_request_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR p_fingerprint IS NULL OR p_fingerprint !~ '^[0-9a-f]{64}$' OR p_actor_credential IS NULL OR p_actor_credential !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'welcome outcome reference invalid' USING ERRCODE='22023';END IF;
 PERFORM public.wcb_welcome_gates_v220(p_corp);
 SELECT * INTO w FROM public.wcb_welcome_wire_v225 WHERE request_id=p_request_id::uuid AND txid<>txid_current() AND actor_id=p_actor_id AND actor_credential COLLATE "C"=p_actor_credential COLLATE "C" AND corp_id COLLATE "C"=p_corp COLLATE "C" AND fingerprint COLLATE "C"=p_fingerprint COLLATE "C";
 IF w.request_id IS NOT NULL THEN
  SELECT * INTO r FROM public.wcb_welcome_receipt_v220 WHERE request_id=w.request_id AND actor_id=w.actor_id AND corp_id COLLATE "C"=w.corp_id COLLATE "C" AND txid=w.txid;
 END IF;
 IF r.request_id IS NULL THEN outcome:=NULL;ELSE outcome:=jsonb_build_object('version',1,'kind','replayed','operation',r.operation,'requestId',r.request_id::text,'welcomeId',r.welcome_id,'revision',r.revision,'ownerDigest',r.owner_digest,'authorization','HOLD');END IF;
 RETURN jsonb_build_object('version',1,'kind',CASE WHEN outcome IS NULL THEN 'unresolved' ELSE 'recorded' END,'requestId',p_request_id,'fingerprint',p_fingerprint,'receipt',outcome,'authorization','HOLD');
END $outcome$;
REVOKE ALL ON FUNCTION public.wcb_welcome_wire_close_v225(),public.wcb_welcome_write_v225(text,text,text),public.wcb_welcome_outcome_v225(text,text,integer,text,text) FROM PUBLIC;
ALTER FUNCTION public.wcb_welcome_wire_close_v225() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_write_v225(text,text,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_outcome_v225(text,text,integer,text,text) OWNER TO "${owner}";
`;
}
