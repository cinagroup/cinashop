/** Source-only, uninstalled. Gateway authenticates the actor and supplies the
 * credential consistency hash. Neither this hash nor a reservation is identity. */
export function renderWelcomeReservationCandidate(owner:string):string {
 if(typeof owner!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(owner))throw Error('welcome_reservation_owner_invalid');
 return `
CREATE TABLE public.wcb_welcome_reservation_v227(
 request_id uuid PRIMARY KEY,
 corp_id text COLLATE "C" NOT NULL CHECK(corp_id ~ '^[A-Za-z0-9_-]{1,18}$'),
 actor_id integer NOT NULL CHECK(actor_id>0),
 credential_hash text COLLATE "C" NOT NULL CHECK(credential_hash ~ '^[0-9a-f]{64}$'),
 fingerprint text COLLATE "C" NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 operation text COLLATE "C" NOT NULL CHECK(operation IN ('create','update','delete')),
 welcome_id integer NOT NULL CHECK(welcome_id>=0), expected_revision integer NOT NULL CHECK(expected_revision BETWEEN 0 AND 2147483646),
 state text COLLATE "C" NOT NULL CHECK(state IN ('reserved','committed','acknowledged','void')),
 created_at timestamptz NOT NULL, reserved_txid bigint NOT NULL, committed_txid bigint, settled_txid bigint, settled_credential text COLLATE "C",
 CHECK((operation='create' AND welcome_id=0 AND expected_revision=0) OR (operation IN ('update','delete') AND welcome_id>0 AND expected_revision>0)),
 CHECK((state='reserved' AND committed_txid IS NULL AND settled_txid IS NULL AND settled_credential IS NULL) OR
 (state='committed' AND committed_txid IS NOT NULL AND settled_txid IS NULL AND settled_credential IS NULL) OR
 (state='acknowledged' AND committed_txid IS NOT NULL AND settled_txid IS NOT NULL AND settled_credential IS NOT NULL AND settled_credential ~ '^[0-9a-f]{64}$') OR
 (state='void' AND committed_txid IS NULL AND settled_txid IS NOT NULL AND settled_credential IS NOT NULL AND settled_credential ~ '^[0-9a-f]{64}$'))
);
CREATE UNIQUE INDEX wcb_welcome_reservation_active_v227 ON public.wcb_welcome_reservation_v227(corp_id,actor_id) WHERE state IN ('reserved','committed');
REVOKE ALL ON public.wcb_welcome_reservation_v227 FROM PUBLIC;
ALTER TABLE public.wcb_welcome_reservation_v227 OWNER TO "${owner}";
CREATE FUNCTION public.wcb_welcome_reservation_guard_v227() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $guard$
BEGIN
 IF TG_OP IN ('DELETE','TRUNCATE') THEN RAISE EXCEPTION 'reservation immutable' USING ERRCODE='23514';END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.reserved_txid IS DISTINCT FROM txid_current() OR NEW.created_at IS DISTINCT FROM transaction_timestamp() OR NOT (NEW.state='reserved' OR (NEW.state='void' AND NEW.committed_txid IS NULL AND NEW.settled_txid IS NOT DISTINCT FROM txid_current() AND NEW.settled_credential IS NOT DISTINCT FROM NEW.credential_hash)) THEN RAISE EXCEPTION 'reservation creation invalid' USING ERRCODE='23514';END IF;
 ELSE
  IF ROW(NEW.request_id,NEW.corp_id,NEW.actor_id,NEW.credential_hash,NEW.fingerprint,NEW.operation,NEW.welcome_id,NEW.expected_revision,NEW.created_at,NEW.reserved_txid) IS DISTINCT FROM ROW(OLD.request_id,OLD.corp_id,OLD.actor_id,OLD.credential_hash,OLD.fingerprint,OLD.operation,OLD.welcome_id,OLD.expected_revision,OLD.created_at,OLD.reserved_txid) OR OLD.reserved_txid=txid_current() THEN RAISE EXCEPTION 'reservation immutable' USING ERRCODE='23514';END IF;
  IF OLD.state='reserved' AND NEW.state='committed' THEN
   IF NEW.committed_txid IS DISTINCT FROM txid_current() THEN RAISE EXCEPTION 'reservation transition invalid' USING ERRCODE='23514';END IF;
  ELSIF OLD.state='reserved' AND NEW.state='void' THEN
   IF NEW.settled_txid IS DISTINCT FROM txid_current() THEN RAISE EXCEPTION 'reservation transition invalid' USING ERRCODE='23514';END IF;
  ELSIF OLD.state='committed' AND NEW.state='acknowledged' THEN
   IF NEW.committed_txid IS DISTINCT FROM OLD.committed_txid OR OLD.committed_txid=txid_current() OR NEW.settled_txid IS DISTINCT FROM txid_current() OR NEW.settled_credential IS DISTINCT FROM OLD.credential_hash THEN RAISE EXCEPTION 'reservation transition invalid' USING ERRCODE='23514';END IF;
  ELSE RAISE EXCEPTION 'reservation transition invalid' USING ERRCODE='23514';END IF;
 END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER welcome_reservation_guard_v227 BEFORE INSERT OR UPDATE OR DELETE ON public.wcb_welcome_reservation_v227 FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_reservation_guard_v227();
CREATE TRIGGER welcome_reservation_truncate_v227 BEFORE TRUNCATE ON public.wcb_welcome_reservation_v227 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_welcome_reservation_guard_v227();
CREATE FUNCTION public.wcb_welcome_reservation_close_v227() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $close$
DECLARE s public.wcb_welcome_reservation_v227%ROWTYPE;r public.wcb_welcome_receipt_v220%ROWTYPE;w public.wcb_welcome_wire_v225%ROWTYPE;k uuid;
BEGIN
 k:=NEW.request_id;
 SELECT * INTO s FROM public.wcb_welcome_reservation_v227 WHERE request_id=k;
 SELECT * INTO r FROM public.wcb_welcome_receipt_v220 WHERE request_id=k;
 SELECT * INTO w FROM public.wcb_welcome_wire_v225 WHERE request_id=k;
 IF s.request_id IS NULL THEN RAISE EXCEPTION 'reservation closure missing' USING ERRCODE='23514';END IF;
 IF s.state IN ('reserved','void') THEN
  IF r.request_id IS NOT NULL OR w.request_id IS NOT NULL THEN RAISE EXCEPTION 'reservation closure invalid' USING ERRCODE='23514';END IF;
 ELSE
  IF r.request_id IS NULL OR w.request_id IS NULL OR r.txid IS DISTINCT FROM s.committed_txid OR w.txid IS DISTINCT FROM s.committed_txid OR r.actor_id IS DISTINCT FROM s.actor_id OR w.actor_id IS DISTINCT FROM s.actor_id OR r.corp_id COLLATE "C" IS DISTINCT FROM s.corp_id OR w.corp_id COLLATE "C" IS DISTINCT FROM s.corp_id OR w.actor_credential COLLATE "C" IS DISTINCT FROM s.credential_hash OR w.fingerprint COLLATE "C" IS DISTINCT FROM s.fingerprint OR r.operation IS DISTINCT FROM s.operation OR r.revision IS DISTINCT FROM s.expected_revision+1 OR (s.operation<>'create' AND r.welcome_id IS DISTINCT FROM s.welcome_id) THEN RAISE EXCEPTION 'reservation closure invalid' USING ERRCODE='23514';END IF;
 END IF;
 IF TG_TABLE_NAME IN ('wcb_welcome_receipt_v220','wcb_welcome_wire_v225') AND s.committed_txid IS DISTINCT FROM txid_current() THEN RAISE EXCEPTION 'reservation transaction invalid' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $close$;
CREATE CONSTRAINT TRIGGER welcome_reservation_close_v227 AFTER INSERT OR UPDATE ON public.wcb_welcome_reservation_v227 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_reservation_close_v227();
CREATE CONSTRAINT TRIGGER welcome_reservation_receipt_close_v227 AFTER INSERT ON public.wcb_welcome_receipt_v220 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_reservation_close_v227();
CREATE CONSTRAINT TRIGGER welcome_reservation_wire_close_v227 AFTER INSERT ON public.wcb_welcome_wire_v225 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_welcome_reservation_close_v227();
CREATE FUNCTION public.wcb_welcome_reserve_v227(p_corp text,p_actor integer,p_credential text,p_reference text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $reserve$
DECLARE j jsonb;k uuid;v_op text;v_id integer;v_rev integer;s public.wcb_welcome_reservation_v227%ROWTYPE;q public.wcb_welcome_reservation_v227%ROWTYPE;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_actor IS NULL OR p_actor<1 OR p_credential IS NULL OR p_credential !~ '^[0-9a-f]{64}$' OR p_reference IS NULL OR octet_length(p_reference)>8192 THEN RAISE EXCEPTION 'reservation reference invalid' USING ERRCODE='22023';END IF;
 IF (p_reference IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'reservation reference invalid' USING ERRCODE='22023';END IF;
 j:=p_reference::jsonb;
 IF (SELECT count(*) FROM jsonb_object_keys(j))<>6 OR NOT (j ?& ARRAY['version','requestId','fingerprint','operation','welcomeId','expectedRevision']) OR j->'version' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(j->'requestId') IS DISTINCT FROM 'string' OR (j->>'requestId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR jsonb_typeof(j->'fingerprint') IS DISTINCT FROM 'string' OR (j->>'fingerprint') !~ '^[0-9a-f]{64}$' OR jsonb_typeof(j->'operation') IS DISTINCT FROM 'string' OR (j->>'operation') NOT IN ('create','update','delete') OR jsonb_typeof(j->'welcomeId') IS DISTINCT FROM 'number' OR (j->>'welcomeId') !~ '^(0|[1-9][0-9]{0,9})$' OR jsonb_typeof(j->'expectedRevision') IS DISTINCT FROM 'number' OR (j->>'expectedRevision') !~ '^(0|[1-9][0-9]{0,9})$' THEN RAISE EXCEPTION 'reservation reference invalid' USING ERRCODE='22023';END IF;
 IF (j->>'welcomeId')::bigint>2147483647 OR (j->>'expectedRevision')::bigint>2147483646 THEN RAISE EXCEPTION 'reservation reference invalid' USING ERRCODE='22023';END IF;
 k:=(j->>'requestId')::uuid;v_op:=j->>'operation';v_id:=(j->>'welcomeId')::integer;v_rev:=(j->>'expectedRevision')::integer;
 IF (v_op='create' AND (v_id<>0 OR v_rev<>0)) OR (v_op<>'create' AND (v_id=0 OR v_rev=0)) THEN RAISE EXCEPTION 'reservation reference invalid' USING ERRCODE='22023';END IF;
 PERFORM public.wcb_welcome_gates_v220(p_corp);
 SELECT * INTO s FROM public.wcb_welcome_reservation_v227 WHERE request_id=k FOR UPDATE;
 IF s.request_id IS NOT NULL THEN
  IF ROW(s.corp_id,s.actor_id,s.credential_hash,s.fingerprint,s.operation,s.welcome_id,s.expected_revision) IS DISTINCT FROM ROW(p_corp,p_actor,p_credential,j->>'fingerprint',v_op,v_id,v_rev) THEN RAISE EXCEPTION 'reservation conflict' USING ERRCODE='23514';END IF;
  IF s.state IN ('acknowledged','void') THEN
   SELECT * INTO q FROM public.wcb_welcome_reservation_v227 WHERE corp_id=p_corp COLLATE "C" AND actor_id=p_actor AND state IN ('reserved','committed') FOR UPDATE;
   IF q.request_id IS NOT NULL THEN s:=q;END IF;
  END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.wcb_welcome_receipt_v220 WHERE request_id=k) OR EXISTS(SELECT 1 FROM public.wcb_welcome_wire_v225 WHERE request_id=k) THEN RAISE EXCEPTION 'reservation conflict' USING ERRCODE='23514';END IF;
  SELECT * INTO s FROM public.wcb_welcome_reservation_v227 WHERE corp_id=p_corp COLLATE "C" AND actor_id=p_actor AND state IN ('reserved','committed') FOR UPDATE;
  IF s.request_id IS NULL THEN
   INSERT INTO public.wcb_welcome_reservation_v227(request_id,corp_id,actor_id,credential_hash,fingerprint,operation,welcome_id,expected_revision,state,created_at,reserved_txid) VALUES(k,p_corp,p_actor,p_credential,j->>'fingerprint',v_op,v_id,v_rev,'reserved',transaction_timestamp(),txid_current()) RETURNING * INTO s;
  END IF;
 END IF;
 RETURN jsonb_build_object('version',1,'kind','welcome-reservation','reservation',jsonb_build_object('requestId',s.request_id::text,'fingerprint',s.fingerprint,'operation',s.operation,'welcomeId',s.welcome_id,'expectedRevision',s.expected_revision,'actorId',s.actor_id,'corpId',s.corp_id,'state',s.state),'authorization','HOLD');
END $reserve$;
CREATE FUNCTION public.wcb_welcome_discover_v227(p_corp text,p_actor integer) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $discover$
DECLARE s public.wcb_welcome_reservation_v227%ROWTYPE;x jsonb:=NULL;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_actor IS NULL OR p_actor<1 THEN RAISE EXCEPTION 'reservation reference invalid' USING ERRCODE='22023';END IF;
 PERFORM public.wcb_welcome_gates_v220(p_corp);
 SELECT * INTO s FROM public.wcb_welcome_reservation_v227 WHERE corp_id=p_corp COLLATE "C" AND actor_id=p_actor AND state IN ('reserved','committed') FOR UPDATE;
 IF s.request_id IS NOT NULL THEN x:=jsonb_build_object('requestId',s.request_id::text,'fingerprint',s.fingerprint,'operation',s.operation,'welcomeId',s.welcome_id,'expectedRevision',s.expected_revision,'actorId',s.actor_id,'corpId',s.corp_id,'state',s.state);END IF;
 RETURN jsonb_build_object('version',1,'kind','welcome-reservation','reservation',x,'authorization','HOLD');
END $discover$;
CREATE FUNCTION public.wcb_welcome_settle_v227(p_corp text,p_actor integer,p_credential text,p_reference text,p_action text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $settle$
DECLARE j jsonb;k uuid;v_op text;v_id integer;v_rev integer;s public.wcb_welcome_reservation_v227%ROWTYPE;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_actor IS NULL OR p_actor<1 OR p_credential IS NULL OR p_credential !~ '^[0-9a-f]{64}$' OR p_action IS NULL OR p_action NOT IN ('ack','void') OR p_reference IS NULL OR octet_length(p_reference)>8192 THEN RAISE EXCEPTION 'reservation reference invalid' USING ERRCODE='22023';END IF;
 IF (p_reference IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'reservation reference invalid' USING ERRCODE='22023';END IF;
 j:=p_reference::jsonb;
 IF (SELECT count(*) FROM jsonb_object_keys(j))<>6 OR NOT (j ?& ARRAY['version','requestId','fingerprint','operation','welcomeId','expectedRevision']) OR j->'version' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(j->'requestId') IS DISTINCT FROM 'string' OR (j->>'requestId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR jsonb_typeof(j->'fingerprint') IS DISTINCT FROM 'string' OR (j->>'fingerprint') !~ '^[0-9a-f]{64}$' OR jsonb_typeof(j->'operation') IS DISTINCT FROM 'string' OR (j->>'operation') NOT IN ('create','update','delete') OR jsonb_typeof(j->'welcomeId') IS DISTINCT FROM 'number' OR (j->>'welcomeId') !~ '^(0|[1-9][0-9]{0,9})$' OR jsonb_typeof(j->'expectedRevision') IS DISTINCT FROM 'number' OR (j->>'expectedRevision') !~ '^(0|[1-9][0-9]{0,9})$' THEN RAISE EXCEPTION 'reservation reference invalid' USING ERRCODE='22023';END IF;
 IF (j->>'welcomeId')::bigint>2147483647 OR (j->>'expectedRevision')::bigint>2147483646 THEN RAISE EXCEPTION 'reservation reference invalid' USING ERRCODE='22023';END IF;
 k:=(j->>'requestId')::uuid;v_op:=j->>'operation';v_id:=(j->>'welcomeId')::integer;v_rev:=(j->>'expectedRevision')::integer;
 IF (v_op='create' AND (v_id<>0 OR v_rev<>0)) OR (v_op<>'create' AND (v_id=0 OR v_rev=0)) THEN RAISE EXCEPTION 'reservation reference invalid' USING ERRCODE='22023';END IF;
 PERFORM public.wcb_welcome_gates_v220(p_corp);
 SELECT * INTO s FROM public.wcb_welcome_reservation_v227 WHERE request_id=k FOR UPDATE;
 IF s.request_id IS NULL THEN
  IF p_action<>'void' OR EXISTS(SELECT 1 FROM public.wcb_welcome_receipt_v220 WHERE request_id=k) OR EXISTS(SELECT 1 FROM public.wcb_welcome_wire_v225 WHERE request_id=k) THEN RAISE EXCEPTION 'reservation conflict' USING ERRCODE='23514';END IF;
  INSERT INTO public.wcb_welcome_reservation_v227(request_id,corp_id,actor_id,credential_hash,fingerprint,operation,welcome_id,expected_revision,state,created_at,reserved_txid,settled_txid,settled_credential)
   VALUES(k,p_corp,p_actor,p_credential,j->>'fingerprint',v_op,v_id,v_rev,'void',transaction_timestamp(),txid_current(),txid_current(),p_credential) RETURNING * INTO s;
 ELSE
  IF ROW(s.corp_id,s.actor_id,s.fingerprint,s.operation,s.welcome_id,s.expected_revision) IS DISTINCT FROM ROW(p_corp,p_actor,j->>'fingerprint',v_op,v_id,v_rev) OR s.reserved_txid=txid_current() THEN RAISE EXCEPTION 'reservation conflict' USING ERRCODE='23514';END IF;
  IF p_action='void' AND s.state='reserved' THEN
   IF EXISTS(SELECT 1 FROM public.wcb_welcome_receipt_v220 WHERE request_id=k) OR EXISTS(SELECT 1 FROM public.wcb_welcome_wire_v225 WHERE request_id=k) THEN RAISE EXCEPTION 'reservation conflict' USING ERRCODE='23514';END IF;
   UPDATE public.wcb_welcome_reservation_v227 SET state='void',settled_txid=txid_current(),settled_credential=p_credential WHERE request_id=k RETURNING * INTO s;
  ELSIF p_action='ack' AND s.state='committed' AND s.credential_hash=p_credential AND s.committed_txid<>txid_current() THEN
   UPDATE public.wcb_welcome_reservation_v227 SET state='acknowledged',settled_txid=txid_current(),settled_credential=p_credential WHERE request_id=k RETURNING * INTO s;
  ELSIF NOT ((p_action='void' AND s.state='void') OR (p_action='ack' AND s.state='acknowledged' AND s.credential_hash=p_credential)) THEN RAISE EXCEPTION 'reservation conflict' USING ERRCODE='23514';END IF;
 END IF;
 RETURN jsonb_build_object('version',1,'kind','welcome-reservation','reservation',jsonb_build_object('requestId',s.request_id::text,'fingerprint',s.fingerprint,'operation',s.operation,'welcomeId',s.welcome_id,'expectedRevision',s.expected_revision,'actorId',s.actor_id,'corpId',s.corp_id,'state',s.state),'authorization','HOLD');
END $settle$;
CREATE FUNCTION public.wcb_welcome_write_v227(p_command_text text,p_wire_text text,p_credential text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $write$
DECLARE c jsonb;k uuid;v_actor integer;v_corp text;v_op text;v_id integer;v_rev integer;v_hash text;s public.wcb_welcome_reservation_v227%ROWTYPE;r jsonb;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_command_text IS NULL OR p_wire_text IS NULL OR p_credential IS NULL OR p_credential !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'reservation write invalid' USING ERRCODE='22023';END IF;
 IF (p_command_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true OR (p_wire_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'reservation write invalid' USING ERRCODE='22023';END IF;
 c:=p_command_text::jsonb;
 IF jsonb_typeof(c->'requestId') IS DISTINCT FROM 'string' OR (c->>'requestId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR jsonb_typeof(c->'corpId') IS DISTINCT FROM 'string' OR (c->>'corpId') !~ '^[A-Za-z0-9_-]{1,18}$' OR jsonb_typeof(c->'actorId') IS DISTINCT FROM 'number' OR (c->>'actorId') !~ '^[1-9][0-9]{0,9}$' OR jsonb_typeof(c->'operation') IS DISTINCT FROM 'string' OR (c->>'operation') NOT IN ('create','update','delete') OR jsonb_typeof(c->'welcomeId') IS DISTINCT FROM 'number' OR (c->>'welcomeId') !~ '^(0|[1-9][0-9]{0,9})$' OR jsonb_typeof(c->'expectedRevision') IS DISTINCT FROM 'number' OR (c->>'expectedRevision') !~ '^(0|[1-9][0-9]{0,9})$' THEN RAISE EXCEPTION 'reservation write invalid' USING ERRCODE='22023';END IF;
 IF (c->>'actorId')::bigint>2147483647 OR (c->>'welcomeId')::bigint>2147483647 OR (c->>'expectedRevision')::bigint>2147483646 THEN RAISE EXCEPTION 'reservation write invalid' USING ERRCODE='22023';END IF;
 k:=(c->>'requestId')::uuid;v_actor:=(c->>'actorId')::integer;v_corp:=c->>'corpId';v_op:=c->>'operation';v_id:=(c->>'welcomeId')::integer;v_rev:=(c->>'expectedRevision')::integer;
 v_hash:=encode(sha256(convert_to('cinashop.welcome.wire.v225'||chr(10)||p_wire_text,'UTF8')),'hex');
 PERFORM public.wcb_welcome_gates_v220(v_corp);
 SELECT * INTO s FROM public.wcb_welcome_reservation_v227 WHERE request_id=k FOR UPDATE;
 IF s.request_id IS NULL OR s.reserved_txid=txid_current() OR ROW(s.corp_id,s.actor_id,s.credential_hash,s.fingerprint,s.operation,s.welcome_id,s.expected_revision) IS DISTINCT FROM ROW(v_corp,v_actor,p_credential,v_hash,v_op,v_id,v_rev) OR s.state NOT IN ('reserved','committed','acknowledged') THEN RAISE EXCEPTION 'reservation conflict' USING ERRCODE='23514';END IF;
 r:=public.wcb_welcome_write_v225(p_command_text,p_wire_text,p_credential);
 IF s.state='reserved' AND r->>'kind'='written' THEN
  UPDATE public.wcb_welcome_reservation_v227 SET state='committed',committed_txid=txid_current() WHERE request_id=k;
 ELSIF s.state IN ('committed','acknowledged') AND r->>'kind'='replayed' THEN NULL;
 ELSE RAISE EXCEPTION 'reservation effect conflict' USING ERRCODE='23514';END IF;
 RETURN r;
END $write$;
REVOKE ALL ON FUNCTION public.wcb_welcome_reservation_guard_v227(),public.wcb_welcome_reservation_close_v227(),public.wcb_welcome_reserve_v227(text,integer,text,text),public.wcb_welcome_discover_v227(text,integer),public.wcb_welcome_settle_v227(text,integer,text,text,text),public.wcb_welcome_write_v227(text,text,text) FROM PUBLIC;
ALTER FUNCTION public.wcb_welcome_reservation_guard_v227() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_reservation_close_v227() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_reserve_v227(text,integer,text,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_discover_v227(text,integer) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_settle_v227(text,integer,text,text,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_welcome_write_v227(text,text,text) OWNER TO "${owner}";
`;
}
