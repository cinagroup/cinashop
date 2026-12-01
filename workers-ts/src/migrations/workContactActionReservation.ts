/** Uninstalled source candidate. Trusted HTTP authenticates the actor and
 * supplies the server-derived credential consistency hash; neither a hash nor
 * a stored reservation is authentication or a permit to send. */
export function renderContactActionReservationCandidate(owner:string,processOwner:string):string {
 if(typeof processOwner!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(processOwner)||owner===processOwner)throw Error('action_reservation_owner_invalid');
 if(typeof owner!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(owner))throw Error('action_reservation_owner_invalid');
 return `
CREATE TABLE public.wcb_action_reservation_v231(
 request_id uuid PRIMARY KEY,
 corp_id text COLLATE "C" NOT NULL CHECK(corp_id ~ '^[A-Za-z0-9_-]{1,18}$'),
 actor_id integer NOT NULL CHECK(actor_id>0),
 credential_hash text COLLATE "C" NOT NULL CHECK(credential_hash ~ '^[0-9a-f]{64}$'),
 fingerprint text COLLATE "C" NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 reference jsonb NOT NULL CHECK(jsonb_typeof(reference)='object'),
 state text COLLATE "C" NOT NULL CHECK(state IN('reserved','committed','acknowledged','void')),
 created_at timestamptz NOT NULL,reserved_txid bigint NOT NULL,committed_txid bigint,settled_txid bigint,settled_credential text COLLATE "C",
 CHECK((state='reserved' AND committed_txid IS NULL AND settled_txid IS NULL AND settled_credential IS NULL) OR
 (state='committed' AND committed_txid IS NOT NULL AND settled_txid IS NULL AND settled_credential IS NULL) OR
 (state='acknowledged' AND committed_txid IS NOT NULL AND settled_txid IS NOT NULL AND settled_credential IS NOT NULL AND settled_credential ~ '^[0-9a-f]{64}$') OR
 (state='void' AND committed_txid IS NULL AND settled_txid IS NOT NULL AND settled_credential IS NOT NULL AND settled_credential ~ '^[0-9a-f]{64}$'))
);
CREATE UNIQUE INDEX wcb_action_reservation_active_v231 ON public.wcb_action_reservation_v231(corp_id,actor_id) WHERE state IN ('reserved','committed');
REVOKE ALL ON public.wcb_action_reservation_v231 FROM PUBLIC;
ALTER TABLE public.wcb_action_reservation_v231 OWNER TO "${owner}";
GRANT SELECT ON public.wcb_action_reservation_v231 TO "${processOwner}";
GRANT UPDATE(state,committed_txid) ON public.wcb_action_reservation_v231 TO "${processOwner}";
CREATE FUNCTION public.wcb_action_reference_v231(p_text text) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $reference$
DECLARE j jsonb;
BEGIN
 IF p_text IS NULL OR octet_length(p_text)>8192 THEN RAISE EXCEPTION 'action reference invalid' USING ERRCODE='22023'; END IF;
 IF (p_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'action reference invalid' USING ERRCODE='22023'; END IF;
 j:=p_text::jsonb;
 IF (SELECT count(*) FROM jsonb_object_keys(j))<>13 OR NOT(j ?& ARRAY['version','requestId','fingerprint','actionId','actionKey','actionType','actionVersion','observedStateHash','operation','fromStatus','actorId','corpId','scopeKey']) OR j->'version' IS DISTINCT FROM '1'::jsonb
 OR jsonb_typeof(j->'requestId') IS DISTINCT FROM 'string' OR (j->>'requestId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
 OR jsonb_typeof(j->'fingerprint') IS DISTINCT FROM 'string' OR (j->>'fingerprint') !~ '^[0-9a-f]{64}$'
 OR jsonb_typeof(j->'actionKey') IS DISTINCT FROM 'string' OR (j->>'actionKey') !~ '^[0-9a-f]{64}$'
 OR jsonb_typeof(j->'observedStateHash') IS DISTINCT FROM 'string' OR (j->>'observedStateHash') !~ '^[0-9a-f]{64}$'
 OR jsonb_typeof(j->'scopeKey') IS DISTINCT FROM 'string' OR (j->>'scopeKey') !~ '^[0-9a-f]{64}$'
 OR jsonb_typeof(j->'corpId') IS DISTINCT FROM 'string' OR (j->>'corpId') !~ '^[A-Za-z0-9_-]{1,18}$'
 OR jsonb_typeof(j->'actionId') IS DISTINCT FROM 'number' OR (j->>'actionId') !~ '^[1-9][0-9]{0,9}$'
 OR jsonb_typeof(j->'actionVersion') IS DISTINCT FROM 'number' OR (j->>'actionVersion') !~ '^[1-9][0-9]{0,9}$'
 OR jsonb_typeof(j->'actorId') IS DISTINCT FROM 'number' OR (j->>'actorId') !~ '^[1-9][0-9]{0,9}$'
 OR jsonb_typeof(j->'actionType') IS DISTINCT FROM 'string' OR (j->>'actionType') NOT IN ('WELCOME_SEND','AUTO_TAG','CLIENT_UID_LINK')
 OR jsonb_typeof(j->'fromStatus') IS DISTINCT FROM 'string' OR (j->>'fromStatus') NOT IN ('UNKNOWN','DEAD')
 OR jsonb_typeof(j->'operation') IS DISTINCT FROM 'string' OR (j->>'operation') NOT IN ('CONFIRM_SUCCEEDED','RETRY_WITH_RISK','CLOSE') THEN RAISE EXCEPTION 'action reference invalid' USING ERRCODE='22023';END IF;
 IF (j->>'actionId')::bigint>2147483647 OR (j->>'actorId')::bigint>2147483647 OR (j->>'actionVersion')::bigint>2147483646 OR ((j->>'operation')='CONFIRM_SUCCEEDED' AND (j->>'fromStatus')<>'UNKNOWN') OR ((j->>'operation')='RETRY_WITH_RISK' AND (j->>'actionType')='WELCOME_SEND') THEN RAISE EXCEPTION 'action reference invalid' USING ERRCODE='22023';END IF;
 RETURN j;
END $reference$;
CREATE FUNCTION public.wcb_action_decision_gates_v231(p_corp text) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $gates$
BEGIN
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' THEN RAISE EXCEPTION 'action corp invalid' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(731746,4);
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-channel-statistics-maintenance:v0188',0)) THEN RAISE EXCEPTION 'action maintenance busy' USING ERRCODE='55P03';END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-worker-maintenance:v0189',0)) THEN RAISE EXCEPTION 'action maintenance busy' USING ERRCODE='55P03';END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-client-maintenance:v0190',0)) THEN RAISE EXCEPTION 'action maintenance busy' USING ERRCODE='55P03';END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-directory-maintenance:v0191',0)) THEN RAISE EXCEPTION 'action maintenance busy' USING ERRCODE='55P03';END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-group-chat-maintenance:v0192',0)) THEN RAISE EXCEPTION 'action maintenance busy' USING ERRCODE='55P03';END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-external-tag-maintenance:v0193',0)) THEN RAISE EXCEPTION 'action maintenance busy' USING ERRCODE='55P03';END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-contact-action-maintenance:v0194',0)) THEN RAISE EXCEPTION 'action maintenance busy' USING ERRCODE='55P03';END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-other-maintenance:v0195',0)) THEN RAISE EXCEPTION 'action maintenance busy' USING ERRCODE='55P03';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('work-channel-statistics:'||p_corp,0));
 PERFORM public.wcb_action_catalog_v231();
END $gates$;
CREATE FUNCTION public.wcb_action_reservation_guard_v231() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $guard$
BEGIN
 IF TG_OP IN ('DELETE','TRUNCATE') THEN RAISE EXCEPTION 'action reservation immutable' USING ERRCODE='23514';END IF;
 IF public.wcb_action_reference_v231(NEW.reference::text) IS DISTINCT FROM NEW.reference OR NEW.reference->>'requestId' IS DISTINCT FROM NEW.request_id::text OR NEW.reference->>'corpId' COLLATE "C" IS DISTINCT FROM NEW.corp_id COLLATE "C" OR (NEW.reference->>'actorId')::integer IS DISTINCT FROM NEW.actor_id OR NEW.reference->>'fingerprint' COLLATE "C" IS DISTINCT FROM NEW.fingerprint COLLATE "C" THEN RAISE EXCEPTION 'action reservation identity invalid' USING ERRCODE='23514';END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.reserved_txid IS DISTINCT FROM txid_current() OR NEW.created_at IS DISTINCT FROM transaction_timestamp() OR NOT(NEW.state='reserved' OR (NEW.state='void' AND NEW.committed_txid IS NULL AND NEW.settled_txid IS NOT DISTINCT FROM txid_current() AND NEW.settled_credential IS NOT DISTINCT FROM NEW.credential_hash)) THEN RAISE EXCEPTION 'action reservation insert invalid' USING ERRCODE='23514';END IF;
 ELSE
  IF ROW(NEW.request_id,NEW.corp_id,NEW.actor_id,NEW.credential_hash,NEW.fingerprint,NEW.reference,NEW.created_at,NEW.reserved_txid) IS DISTINCT FROM ROW(OLD.request_id,OLD.corp_id,OLD.actor_id,OLD.credential_hash,OLD.fingerprint,OLD.reference,OLD.created_at,OLD.reserved_txid) OR OLD.reserved_txid=txid_current() THEN RAISE EXCEPTION 'action reservation immutable' USING ERRCODE='23514';END IF;
  IF OLD.state='reserved' AND NEW.state='committed' THEN
   IF NEW.committed_txid IS DISTINCT FROM txid_current() THEN RAISE EXCEPTION 'action reservation transition invalid' USING ERRCODE='23514';END IF;
  ELSIF OLD.state='reserved' AND NEW.state='void' THEN
   IF NEW.settled_txid IS DISTINCT FROM txid_current() THEN RAISE EXCEPTION 'action reservation transition invalid' USING ERRCODE='23514';END IF;
  ELSIF OLD.state='committed' AND NEW.state='acknowledged' THEN
   IF NEW.committed_txid IS DISTINCT FROM OLD.committed_txid OR OLD.committed_txid=txid_current() OR NEW.settled_txid IS DISTINCT FROM txid_current() OR NEW.settled_credential IS DISTINCT FROM OLD.credential_hash THEN RAISE EXCEPTION 'action reservation transition invalid' USING ERRCODE='23514';END IF;
  ELSE RAISE EXCEPTION 'action reservation transition invalid' USING ERRCODE='23514';END IF;
 END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER wcb_action_reservation_guard_v231 BEFORE INSERT OR UPDATE OR DELETE ON public.wcb_action_reservation_v231 FOR EACH ROW EXECUTE FUNCTION public.wcb_action_reservation_guard_v231();
CREATE TRIGGER wcb_action_reservation_truncate_v231 BEFORE TRUNCATE ON public.wcb_action_reservation_v231 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_action_reservation_guard_v231();
CREATE FUNCTION public.wcb_action_reserve_v231(p_corp text,p_actor integer,p_credential text,p_reference text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $reserve$
DECLARE j jsonb;k uuid;s public.wcb_action_reservation_v231%ROWTYPE;q public.wcb_action_reservation_v231%ROWTYPE;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_actor IS NULL OR p_actor<1 OR p_credential IS NULL OR p_credential !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'action reservation invalid' USING ERRCODE='22023';END IF;
 j:=public.wcb_action_reference_v231(p_reference);k:=(j->>'requestId')::uuid;
 IF j->>'corpId' COLLATE "C" IS DISTINCT FROM p_corp COLLATE "C" OR (j->>'actorId')::integer IS DISTINCT FROM p_actor THEN RAISE EXCEPTION 'action reservation invalid' USING ERRCODE='22023';END IF;
 PERFORM public.wcb_action_decision_gates_v231(p_corp);
 SELECT * INTO s FROM public.wcb_action_reservation_v231 WHERE request_id=k FOR UPDATE;
 IF s.request_id IS NOT NULL THEN
  IF ROW(s.corp_id,s.actor_id,s.credential_hash,s.fingerprint,s.reference) IS DISTINCT FROM ROW(p_corp,p_actor,p_credential,j->>'fingerprint',j) THEN RAISE EXCEPTION 'action reservation conflict' USING ERRCODE='23514';END IF;
  IF s.state IN ('acknowledged','void') THEN
   SELECT * INTO q FROM public.wcb_action_reservation_v231 WHERE corp_id=p_corp COLLATE "C" AND actor_id=p_actor AND state IN ('reserved','committed') FOR UPDATE;
   IF q.request_id IS NOT NULL THEN s:=q;END IF;
  END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.wcb_action_decision_receipt_v231 WHERE request_id=k) THEN RAISE EXCEPTION 'action reservation conflict' USING ERRCODE='23514';END IF;
  SELECT * INTO s FROM public.wcb_action_reservation_v231 WHERE corp_id=p_corp COLLATE "C" AND actor_id=p_actor AND state IN ('reserved','committed') FOR UPDATE;
  IF s.request_id IS NULL THEN
   INSERT INTO public.wcb_action_reservation_v231(request_id,corp_id,actor_id,credential_hash,fingerprint,reference,state,created_at,reserved_txid) VALUES(k,p_corp,p_actor,p_credential,j->>'fingerprint',j,'reserved',transaction_timestamp(),txid_current()) RETURNING * INTO s;
  END IF;
 END IF;
 RETURN jsonb_build_object('version',1,'kind','action-reservation','reservation',s.reference||jsonb_build_object('state',s.state),'authorization','HOLD');
END $reserve$;
CREATE FUNCTION public.wcb_action_discover_v231(p_corp text,p_actor integer) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $discover$
DECLARE s public.wcb_action_reservation_v231%ROWTYPE;x jsonb:=NULL;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_actor IS NULL OR p_actor<1 THEN RAISE EXCEPTION 'action reservation invalid' USING ERRCODE='22023';END IF;
 PERFORM public.wcb_action_decision_gates_v231(p_corp);
 SELECT * INTO s FROM public.wcb_action_reservation_v231 WHERE corp_id=p_corp COLLATE "C" AND actor_id=p_actor AND state IN ('reserved','committed') FOR UPDATE;
 IF s.request_id IS NOT NULL THEN x:=s.reference||jsonb_build_object('state',s.state);END IF;
 RETURN jsonb_build_object('version',1,'kind','action-reservation','reservation',x,'authorization','HOLD');
END $discover$;
CREATE FUNCTION public.wcb_action_settle_v231(p_corp text,p_actor integer,p_credential text,p_reference text,p_action text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $settle$
DECLARE j jsonb;k uuid;s public.wcb_action_reservation_v231%ROWTYPE;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_actor IS NULL OR p_actor<1 OR p_credential IS NULL OR p_credential !~ '^[0-9a-f]{64}$' OR p_action IS NULL OR p_action NOT IN ('ack','void') THEN RAISE EXCEPTION 'action reservation invalid' USING ERRCODE='22023';END IF;
 j:=public.wcb_action_reference_v231(p_reference);k:=(j->>'requestId')::uuid;
 IF j->>'corpId' COLLATE "C" IS DISTINCT FROM p_corp COLLATE "C" OR (j->>'actorId')::integer IS DISTINCT FROM p_actor THEN RAISE EXCEPTION 'action reservation invalid' USING ERRCODE='22023';END IF;
 PERFORM public.wcb_action_decision_gates_v231(p_corp);
 SELECT * INTO s FROM public.wcb_action_reservation_v231 WHERE request_id=k FOR UPDATE;
 IF s.request_id IS NULL THEN
  IF p_action<>'void' OR EXISTS(SELECT 1 FROM public.wcb_action_decision_receipt_v231 WHERE request_id=k) THEN RAISE EXCEPTION 'action reservation conflict' USING ERRCODE='23514';END IF;
  INSERT INTO public.wcb_action_reservation_v231(request_id,corp_id,actor_id,credential_hash,fingerprint,reference,state,created_at,reserved_txid,settled_txid,settled_credential)
   VALUES(k,p_corp,p_actor,p_credential,j->>'fingerprint',j,'void',transaction_timestamp(),txid_current(),txid_current(),p_credential) RETURNING * INTO s;
 ELSE
  IF ROW(s.corp_id,s.actor_id,s.fingerprint,s.reference) IS DISTINCT FROM ROW(p_corp,p_actor,j->>'fingerprint',j) OR s.reserved_txid=txid_current() THEN RAISE EXCEPTION 'action reservation conflict' USING ERRCODE='23514';END IF;
  IF p_action='void' AND s.state='reserved' THEN
   IF EXISTS(SELECT 1 FROM public.wcb_action_decision_receipt_v231 WHERE request_id=k) THEN RAISE EXCEPTION 'action reservation conflict' USING ERRCODE='23514';END IF;
   UPDATE public.wcb_action_reservation_v231 SET state='void',settled_txid=txid_current(),settled_credential=p_credential WHERE request_id=k RETURNING * INTO s;
  ELSIF p_action='ack' AND s.state='committed' AND s.credential_hash=p_credential AND s.committed_txid<>txid_current() THEN
   UPDATE public.wcb_action_reservation_v231 SET state='acknowledged',settled_txid=txid_current(),settled_credential=p_credential WHERE request_id=k RETURNING * INTO s;
  ELSIF NOT ((p_action='void' AND s.state='void') OR (p_action='ack' AND s.state='acknowledged' AND s.credential_hash=p_credential)) THEN RAISE EXCEPTION 'action reservation conflict' USING ERRCODE='23514';END IF;
 END IF;
 RETURN jsonb_build_object('version',1,'kind','action-reservation','reservation',s.reference||jsonb_build_object('state',s.state),'authorization','HOLD');
END $settle$;
CREATE FUNCTION public.wcb_action_reservation_check_v231(p_key uuid) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $check$
DECLARE s public.wcb_action_reservation_v231%ROWTYPE;r public.wcb_action_decision_receipt_v231%ROWTYPE;expected_status text;
BEGIN
 SELECT * INTO s FROM public.wcb_action_reservation_v231 WHERE request_id=p_key;
 SELECT * INTO r FROM public.wcb_action_decision_receipt_v231 WHERE request_id=p_key;
 IF s.request_id IS NULL THEN RAISE EXCEPTION 'action reservation missing' USING ERRCODE='23514';END IF;
 IF s.state IN ('reserved','void') THEN
  IF r.request_id IS NOT NULL THEN RAISE EXCEPTION 'action reservation effect conflict' USING ERRCODE='23514';END IF;
 ELSE
  expected_status:=CASE s.reference->>'operation' WHEN 'CONFIRM_SUCCEEDED' THEN 'SUCCEEDED' WHEN 'RETRY_WITH_RISK' THEN 'RETRYABLE' WHEN 'CLOSE' THEN 'CLOSED' END;
  IF r.request_id IS NULL OR r.reference IS DISTINCT FROM s.reference OR r.credential_hash COLLATE "C" IS DISTINCT FROM s.credential_hash COLLATE "C" OR r.fingerprint COLLATE "C" IS DISTINCT FROM s.fingerprint COLLATE "C" OR r.corp_id COLLATE "C" IS DISTINCT FROM s.corp_id COLLATE "C" OR r.actor_id IS DISTINCT FROM s.actor_id OR r.transaction_id IS DISTINCT FROM s.committed_txid OR r.action_id IS DISTINCT FROM (s.reference->>'actionId')::integer OR r.action_key COLLATE "C" IS DISTINCT FROM (s.reference->>'actionKey') COLLATE "C" OR r.action_type IS DISTINCT FROM s.reference->>'actionType' OR r.version_before IS DISTINCT FROM (s.reference->>'actionVersion')::integer OR r.version_after IS DISTINCT FROM (s.reference->>'actionVersion')::integer+1 OR r.operation IS DISTINCT FROM s.reference->>'operation' OR r.from_status IS DISTINCT FROM s.reference->>'fromStatus' OR r.to_status IS DISTINCT FROM expected_status THEN RAISE EXCEPTION 'action reservation effect conflict' USING ERRCODE='23514';END IF;
 END IF;
END $check$;
CREATE FUNCTION public.wcb_action_reservation_close_v231() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $close$
DECLARE s public.wcb_action_reservation_v231%ROWTYPE;
BEGIN
 PERFORM public.wcb_action_reservation_check_v231(NEW.request_id);
 IF TG_TABLE_NAME='wcb_action_decision_receipt_v231' THEN
  SELECT * INTO s FROM public.wcb_action_reservation_v231 WHERE request_id=NEW.request_id;
  IF s.committed_txid IS DISTINCT FROM txid_current() THEN RAISE EXCEPTION 'action reservation transaction invalid' USING ERRCODE='23514';END IF;
 END IF;
 RETURN NULL;
END $close$;
CREATE CONSTRAINT TRIGGER wcb_action_reservation_close_v231 AFTER INSERT OR UPDATE ON public.wcb_action_reservation_v231 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_action_reservation_close_v231();
CREATE CONSTRAINT TRIGGER wcb_action_reservation_receipt_close_v231 AFTER INSERT ON public.wcb_action_decision_receipt_v231 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_action_reservation_close_v231();
CREATE FUNCTION public.wcb_action_outcome_v231(p_corp text,p_actor integer,p_credential text,p_request_id text,p_fingerprint text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $outcome$
DECLARE k uuid;s public.wcb_action_reservation_v231%ROWTYPE;r public.wcb_action_decision_receipt_v231%ROWTYPE;v_receipt jsonb:=NULL;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_actor IS NULL OR p_actor<1 OR p_credential IS NULL OR p_credential !~ '^[0-9a-f]{64}$' OR p_request_id IS NULL OR p_request_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR p_fingerprint IS NULL OR p_fingerprint !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'action outcome invalid' USING ERRCODE='22023';END IF;
 k:=p_request_id::uuid;PERFORM public.wcb_action_decision_gates_v231(p_corp);
 SELECT * INTO s FROM public.wcb_action_reservation_v231 WHERE request_id=k AND corp_id=p_corp COLLATE "C" AND actor_id=p_actor AND credential_hash=p_credential COLLATE "C" AND fingerprint=p_fingerprint COLLATE "C" AND state IN ('committed','acknowledged') AND committed_txid<>txid_current();
 IF s.request_id IS NOT NULL THEN
  PERFORM public.wcb_action_reservation_check_v231(k);
  SELECT * INTO r FROM public.wcb_action_decision_receipt_v231 WHERE request_id=k;
  v_receipt:=jsonb_build_object('version',1,'kind','replayed','requestId',r.request_id::text,'fingerprint',r.fingerprint,'actionId',r.action_id,'actionKey',r.action_key,'actionVersionBefore',r.version_before,'actionVersionAfter',r.version_after,'operation',r.operation,'fromStatus',r.from_status,'toStatus',r.to_status,'authorization','HOLD');
 END IF;
 RETURN jsonb_build_object('version',1,'kind','action-outcome','requestId',p_request_id,'fingerprint',p_fingerprint,'receipt',v_receipt,'authorization','HOLD');
END $outcome$;
REVOKE ALL ON FUNCTION public.wcb_action_reference_v231(text),public.wcb_action_decision_gates_v231(text),public.wcb_action_reservation_guard_v231(),public.wcb_action_reservation_check_v231(uuid),public.wcb_action_reservation_close_v231(),public.wcb_action_reserve_v231(text,integer,text,text),public.wcb_action_discover_v231(text,integer),public.wcb_action_settle_v231(text,integer,text,text,text),public.wcb_action_outcome_v231(text,integer,text,text,text) FROM PUBLIC;
ALTER FUNCTION public.wcb_action_reference_v231(text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_action_decision_gates_v231(text) OWNER TO "${owner}";
GRANT EXECUTE ON FUNCTION public.wcb_action_reference_v231(text),public.wcb_action_decision_gates_v231(text) TO "${processOwner}";
ALTER FUNCTION public.wcb_action_reservation_guard_v231() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_action_reservation_check_v231(uuid) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_action_reservation_close_v231() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_action_reserve_v231(text,integer,text,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_action_discover_v231(text,integer) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_action_settle_v231(text,integer,text,text,text) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_action_outcome_v231(text,integer,text,text,text) OWNER TO "${owner}";
`;
}
