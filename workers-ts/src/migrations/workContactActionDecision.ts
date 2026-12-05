/** Uninstalled source-only decision candidate.  The trusted gateway supplies
 * actor/corp/credential and computes normalized audit values from actual HTTP
 * input; raw wire and provider reference must not be persisted. */
function role(value:string):string {
 if(typeof value!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(value))throw Error('action_decision_owner_invalid');
 return `"${value}"`;
}

/** Must be installed before the reservation closure references this table. */
export function renderContactActionDecisionTables(owner:string,processOwner:string):string {
 const o=role(owner),p=role(processOwner);if(o===p)throw Error('action_decision_distinct_owner_required');
 return `
CREATE TABLE public.wcb_action_decision_receipt_v231 (
 request_id uuid PRIMARY KEY,reference jsonb NOT NULL,credential_hash text NOT NULL,fingerprint text NOT NULL,
 corp_id text COLLATE "C" NOT NULL,actor_id integer NOT NULL,action_id integer NOT NULL,action_key text NOT NULL,action_type text NOT NULL,
 version_before integer NOT NULL,version_after integer NOT NULL,operation text NOT NULL,from_status text NOT NULL,to_status text NOT NULL,
 normalized_hash text NOT NULL,audit_id uuid NOT NULL UNIQUE,transaction_id bigint NOT NULL,nonce uuid NOT NULL,
 reason text NOT NULL,risk_accepted boolean NOT NULL,provider_reference_hash text,add_time integer NOT NULL,
 CONSTRAINT wcb_action_decision_receipt_shape_v231 CHECK(
 jsonb_typeof(reference)='object' AND credential_hash ~ '^[0-9a-f]{64}$' AND fingerprint ~ '^[0-9a-f]{64}$'
 AND corp_id ~ '^[A-Za-z0-9_-]{1,18}$' AND actor_id>0 AND action_id>0 AND action_key ~ '^[0-9a-f]{64}$'
 AND action_type IN ('WELCOME_SEND','AUTO_TAG','CLIENT_UID_LINK') AND version_before BETWEEN 1 AND 2147483646 AND version_after=version_before+1
 AND operation IN ('CONFIRM_SUCCEEDED','RETRY_WITH_RISK','CLOSE') AND from_status IN ('UNKNOWN','DEAD') AND to_status IN ('SUCCEEDED','RETRYABLE','CLOSED')
 AND ((operation='CONFIRM_SUCCEEDED' AND from_status='UNKNOWN' AND to_status='SUCCEEDED') OR (operation='RETRY_WITH_RISK' AND action_type<>'WELCOME_SEND' AND to_status='RETRYABLE' AND risk_accepted) OR (operation='CLOSE' AND to_status='CLOSED'))
 AND normalized_hash ~ '^[0-9a-f]{64}$' AND transaction_id>0 AND char_length(reason) BETWEEN 4 AND 500 AND reason !~ '[[:cntrl:]]'
 AND (provider_reference_hash IS NULL OR provider_reference_hash ~ '^[0-9a-f]{64}$') AND add_time>0)
);
REVOKE ALL ON TABLE public.wcb_action_decision_receipt_v231 FROM PUBLIC;
GRANT SELECT,INSERT ON TABLE public.wcb_action_decision_receipt_v231 TO ${p};
ALTER TABLE public.wcb_action_decision_receipt_v231 OWNER TO ${o};
CREATE FUNCTION public.wcb_action_decision_receipt_immutable_v231() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $immutable$
BEGIN RAISE EXCEPTION 'decision receipt immutable' USING ERRCODE='23514'; END $immutable$;
REVOKE ALL ON FUNCTION public.wcb_action_decision_receipt_immutable_v231() FROM PUBLIC;
ALTER FUNCTION public.wcb_action_decision_receipt_immutable_v231() OWNER TO ${o};
CREATE TRIGGER wcad231receipt_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.wcb_action_decision_receipt_v231 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_action_decision_receipt_immutable_v231();
`;
}

/** Install only after receipt and reservation sources. No raw HTTP wire is
 * stored. This candidate is not installed or commissioned by this renderer. */
export function renderContactActionDecisionCandidate(owner:string,processOwner:string):string {
 const o=role(owner),p=role(processOwner);if(o===p)throw Error('action_decision_distinct_owner_required');
 return `
CREATE TABLE public.wcb_action_decision_marker_v231 (
 transaction_id bigint PRIMARY KEY,request_id uuid NOT NULL UNIQUE,nonce uuid NOT NULL,
 old_row jsonb NOT NULL,new_row jsonb NOT NULL,receipt_row jsonb NOT NULL
);
REVOKE ALL ON TABLE public.wcb_action_decision_marker_v231 FROM PUBLIC;
GRANT SELECT,INSERT,DELETE ON TABLE public.wcb_action_decision_marker_v231 TO ${p};
ALTER TABLE public.wcb_action_decision_marker_v231 OWNER TO ${o};
CREATE FUNCTION public.wcb_action_decision_statement_ok_v231() RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $statement$
 SELECT current_user='${processOwner}' AND EXISTS(SELECT 1 FROM public.wcb_action_decision_marker_v231 m WHERE m.transaction_id=txid_current())
$statement$;
CREATE FUNCTION public.wcb_action_decision_row_ok_v231(p_old public.work_contact_action_outbox,p_new public.work_contact_action_outbox) RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $row$
 SELECT current_user='${processOwner}' AND EXISTS(SELECT 1 FROM public.wcb_action_decision_marker_v231 m WHERE m.transaction_id=txid_current() AND m.old_row=to_jsonb(p_old) AND m.new_row=to_jsonb(p_new))
$row$;
CREATE FUNCTION public.wcb_action_decision_receipt_guard_v231() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $receiptguard$
BEGIN
 IF current_user IS DISTINCT FROM '${processOwner}' OR TG_RELID IS DISTINCT FROM 'public.wcb_action_decision_receipt_v231'::regclass OR TG_OP<>'INSERT' OR TG_WHEN<>'BEFORE' OR TG_LEVEL<>'ROW' OR NOT EXISTS(SELECT 1 FROM public.wcb_action_decision_marker_v231 m WHERE m.transaction_id=txid_current() AND m.request_id=NEW.request_id AND m.nonce=NEW.nonce AND m.receipt_row=to_jsonb(NEW)) THEN RAISE EXCEPTION 'decision receipt marker invalid' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $receiptguard$;
CREATE TRIGGER wcad231receipt_insert BEFORE INSERT ON public.wcb_action_decision_receipt_v231 FOR EACH ROW EXECUTE FUNCTION public.wcb_action_decision_receipt_guard_v231();
CREATE FUNCTION public.wcb_action_decision_marker_close_v231() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $markerclose$
DECLARE a public.work_contact_action_outbox%ROWTYPE;v public.wcb_action_version_v230%ROWTYPE;r public.wcb_action_decision_receipt_v231%ROWTYPE;
BEGIN
 IF TG_RELID IS DISTINCT FROM 'public.wcb_action_decision_marker_v231'::regclass OR TG_OP<>'INSERT' OR NEW.transaction_id IS DISTINCT FROM txid_current() OR EXISTS(SELECT 1 FROM public.wcb_action_decision_marker_v231 WHERE transaction_id=NEW.transaction_id) THEN RAISE EXCEPTION 'decision marker not consumed' USING ERRCODE='23514';END IF;
 SELECT * INTO r FROM public.wcb_action_decision_receipt_v231 WHERE request_id=NEW.request_id;
 SELECT * INTO a FROM public.work_contact_action_outbox WHERE id=(NEW.new_row->>'id')::integer;
 SELECT * INTO v FROM public.wcb_action_version_v230 WHERE action_id=a.id;
 IF r.request_id IS NULL OR to_jsonb(r) IS DISTINCT FROM NEW.receipt_row OR to_jsonb(a) IS DISTINCT FROM NEW.new_row OR v.action_id IS NULL OR v.action_key IS DISTINCT FROM a.action_key OR v.corp_id IS DISTINCT FROM a.corp_id OR v.tombstone OR v.version IS DISTINCT FROM r.version_after THEN RAISE EXCEPTION 'decision marker closure invalid' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $markerclose$;
CREATE CONSTRAINT TRIGGER wcad231marker_close AFTER INSERT ON public.wcb_action_decision_marker_v231 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.wcb_action_decision_marker_close_v231();
REVOKE ALL ON FUNCTION public.wcb_action_decision_statement_ok_v231(),public.wcb_action_decision_row_ok_v231(public.work_contact_action_outbox,public.work_contact_action_outbox),public.wcb_action_decision_receipt_guard_v231(),public.wcb_action_decision_marker_close_v231() FROM PUBLIC;
ALTER FUNCTION public.wcb_action_decision_statement_ok_v231() OWNER TO ${p};
ALTER FUNCTION public.wcb_action_decision_row_ok_v231(public.work_contact_action_outbox,public.work_contact_action_outbox) OWNER TO ${p};
ALTER FUNCTION public.wcb_action_decision_receipt_guard_v231() OWNER TO ${p};
ALTER FUNCTION public.wcb_action_decision_marker_close_v231() OWNER TO ${p};
CREATE FUNCTION public.wcb_action_decide_private_v231(p_command jsonb,p_wire text,p_credential text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $private$
DECLARE ref jsonb;w jsonb;n jsonb;res public.wcb_action_reservation_v231%ROWTYPE;prior public.wcb_action_decision_receipt_v231%ROWTYPE;
 a public.work_contact_action_outbox%ROWTYPE;v public.wcb_action_version_v230%ROWTYPE;sc public.work_channel_statistics_scope%ROWTYPE;pol public.work_callback_worker_policy%ROWTYPE;lease_value public.work_contact_action_lease%ROWTYPE;scope_owner oid;ctx jsonb;new_row jsonb;receipt_row jsonb;
 k uuid;nonce_value uuid:=gen_random_uuid();audit_value uuid:=gen_random_uuid();now_s integer;desired text;normalized_text text;normalized_hash text;reason_value text;provider_hash text;
BEGIN
 IF current_user IS DISTINCT FROM '${processOwner}' OR p_credential !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_command) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(p_command))<>5 OR NOT(p_command ?& ARRAY['version','corpId','actorId','reference','normalized']) OR p_command->'version' IS DISTINCT FROM '1'::jsonb OR (p_wire IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'action decision invalid' USING ERRCODE='22023';END IF;
 ref:=public.wcb_action_reference_v231((p_command->'reference')::text);w:=p_wire::jsonb;n:=p_command->'normalized';
 IF p_command->>'corpId' IS DISTINCT FROM ref->>'corpId' OR p_command->'actorId' IS DISTINCT FROM ref->'actorId' OR jsonb_typeof(n) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(n))<>4 OR NOT(n ?& ARRAY['operation','reason','riskAccepted','providerReferenceHash']) OR n->>'operation' IS DISTINCT FROM ref->>'operation' OR jsonb_typeof(n->'reason') IS DISTINCT FROM 'string' OR jsonb_typeof(n->'riskAccepted') IS DISTINCT FROM 'boolean' OR jsonb_typeof(n->'providerReferenceHash') NOT IN ('string','null') THEN RAISE EXCEPTION 'action decision invalid' USING ERRCODE='22023';END IF;
 IF jsonb_typeof(w) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(w))<>8 OR NOT(w ?& ARRAY['version','method','path','context','actionKey','actionVersion','observedStateHash','body']) OR w->'version' IS DISTINCT FROM '1'::jsonb OR w->>'method' IS DISTINCT FROM 'POST' OR w->>'path' IS DISTINCT FROM '/work/contact_action/'||(ref->>'actionId')||'/decision-v230' OR w->>'context' IS DISTINCT FROM '"'||(ref->>'scopeKey')||'"' OR w->>'actionKey' IS DISTINCT FROM ref->>'actionKey' OR w->'actionVersion' IS DISTINCT FROM ref->'actionVersion' OR w->>'observedStateHash' IS DISTINCT FROM ref->>'observedStateHash' OR jsonb_typeof(w->'body') IS DISTINCT FROM 'string' OR encode(sha256(convert_to('cinashop.contact-action.decision-wire.v230'||chr(10)||p_wire,'UTF8')),'hex') IS DISTINCT FROM ref->>'fingerprint' THEN RAISE EXCEPTION 'action wire mismatch' USING ERRCODE='23514';END IF;
 IF (ref->>'operation')='RETRY_WITH_RISK' AND n->'riskAccepted' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'action risk acceptance missing' USING ERRCODE='23514';END IF;
 reason_value:=n->>'reason';provider_hash:=n->>'providerReferenceHash';
 IF reason_value IS NULL OR char_length(reason_value) NOT BETWEEN 4 AND 500 OR (SELECT COALESCE(sum(CASE WHEN ascii(substr(reason_value,i,1))>65535 THEN 2 ELSE 1 END),0) FROM generate_series(1,char_length(reason_value)) AS g(i)) NOT BETWEEN 8 AND 500 OR reason_value ~ '[[:cntrl:]]' OR (provider_hash IS NOT NULL AND provider_hash !~ '^[0-9a-f]{64}$') THEN RAISE EXCEPTION 'action audit invalid' USING ERRCODE='22023';END IF;
 normalized_text:='{"operation":'||to_json(n->>'operation')::text||',"reason":'||to_json(reason_value)::text||',"riskAccepted":'||(n->'riskAccepted')::text||',"providerReferenceHash":'||COALESCE(to_json(provider_hash)::text,'null')||'}';
 normalized_hash:=encode(sha256(convert_to(normalized_text,'UTF8')),'hex');k:=(ref->>'requestId')::uuid;
 SELECT * INTO res FROM public.wcb_action_reservation_v231 WHERE request_id=k FOR UPDATE;
 IF res.request_id IS NULL OR res.reference IS DISTINCT FROM ref OR res.credential_hash COLLATE "C" IS DISTINCT FROM p_credential COLLATE "C" OR res.corp_id IS DISTINCT FROM ref->>'corpId' OR res.actor_id IS DISTINCT FROM (ref->>'actorId')::integer OR res.fingerprint IS DISTINCT FROM ref->>'fingerprint' OR res.reserved_txid=txid_current() THEN RAISE EXCEPTION 'action reservation mismatch' USING ERRCODE='23514';END IF;
 SELECT * INTO prior FROM public.wcb_action_decision_receipt_v231 WHERE request_id=k;
 IF prior.request_id IS NOT NULL THEN
  IF res.state NOT IN ('committed','acknowledged') OR prior.reference IS DISTINCT FROM ref OR prior.credential_hash IS DISTINCT FROM p_credential OR prior.fingerprint IS DISTINCT FROM ref->>'fingerprint' OR prior.normalized_hash IS DISTINCT FROM normalized_hash OR prior.transaction_id=txid_current() THEN RAISE EXCEPTION 'action replay mismatch' USING ERRCODE='23514';END IF;
  RETURN jsonb_build_object('version',1,'kind','replayed','requestId',prior.request_id::text,'fingerprint',prior.fingerprint,'actionId',prior.action_id,'actionKey',prior.action_key,'actionVersionBefore',prior.version_before,'actionVersionAfter',prior.version_after,'operation',prior.operation,'fromStatus',prior.from_status,'toStatus',prior.to_status,'authorization','HOLD');
 END IF;
 IF res.state<>'reserved' THEN RAISE EXCEPTION 'action reservation unavailable' USING ERRCODE='23514';END IF;
 -- Restore the original 0194 scope/policy admission; the capability replaces
 -- only the worker-session actor test, not source commissioning or fencing.
 SELECT * INTO STRICT sc FROM public.work_channel_statistics_scope q WHERE q.corp_id COLLATE "C"=(ref->>'corpId') COLLATE "C" AND q.retired_at=0;
 SELECT * INTO STRICT pol FROM public.work_callback_worker_policy q WHERE q.corp_id=sc.corp_id AND q.generation=sc.generation AND q.activation_id=sc.activation_id;
 SELECT relowner INTO scope_owner FROM pg_catalog.pg_class WHERE oid='public.work_channel_statistics_scope'::regclass;
 IF sc.activation_id IS NULL OR pol.activation_id IS NULL OR scope_owner IS NULL OR sc.maintenance_role_oid IS DISTINCT FROM scope_owner OR pol.maintenance_role_oid IS DISTINCT FROM scope_owner OR public.wcs_config_scalar_v0188('wechat_work_corpid') IS DISTINCT FROM ref->>'corpId' OR public.wcs_source_fence_v0188(sc) IS DISTINCT FROM true THEN RAISE EXCEPTION 'action source admission unavailable' USING ERRCODE='23514';END IF;
 SELECT * INTO STRICT a FROM public.work_contact_action_outbox WHERE id=(ref->>'actionId')::integer AND corp_id COLLATE "C"=(ref->>'corpId') COLLATE "C" FOR UPDATE;
 SELECT * INTO STRICT v FROM public.wcb_action_version_v230 WHERE action_id=a.id AND action_key=a.action_key AND corp_id=a.corp_id AND NOT tombstone;
 IF a.action_key IS DISTINCT FROM ref->>'actionKey' OR a.action_type IS DISTINCT FROM ref->>'actionType' OR a.status IS DISTINCT FROM ref->>'fromStatus' OR v.version IS DISTINCT FROM (ref->>'actionVersion')::integer OR v.version>=2147483647 THEN RAISE EXCEPTION 'action observation changed' USING ERRCODE='23514';END IF;
 -- Match the unchanged 0194 deferred guard before creating any marker.
 SELECT * INTO lease_value FROM public.work_contact_action_lease q WHERE q.action_id=a.id;
 IF lease_value.action_id IS NOT NULL AND (lease_value.phase IS DISTINCT FROM 'IDLE' OR lease_value.lease_until IS DISTINCT FROM 0 OR EXISTS(SELECT 1 FROM public.work_contact_action_receipt q WHERE q.action_id=a.id AND q.lease_version=lease_value.lease_version AND q.state='BEGUN')) THEN RAISE EXCEPTION 'action lease still active' USING ERRCODE='23514';END IF;
 ctx:=public.wcb_action_read_bridge_v229(a.corp_id,'context',jsonb_build_object('actionId',a.id));
 IF ctx->>'observedStateHash' IS DISTINCT FROM ref->>'observedStateHash' OR (ctx->>'actionVersion')::integer IS DISTINCT FROM v.version THEN RAISE EXCEPTION 'action observation changed' USING ERRCODE='23514';END IF;
 desired:=CASE ref->>'operation' WHEN 'CONFIRM_SUCCEEDED' THEN 'SUCCEEDED' WHEN 'RETRY_WITH_RISK' THEN 'RETRYABLE' WHEN 'CLOSE' THEN 'CLOSED' END;
 IF desired IS NULL OR (ref->>'operation'='CONFIRM_SUCCEEDED' AND a.status<>'UNKNOWN') OR (ref->>'operation'='RETRY_WITH_RISK' AND a.action_type='WELCOME_SEND') THEN RAISE EXCEPTION 'action decision unavailable' USING ERRCODE='23514';END IF;
 now_s:=floor(extract(epoch FROM clock_timestamp()))::integer;IF now_s<a.update_time THEN RAISE EXCEPTION 'action clock invalid' USING ERRCODE='23514';END IF;
 new_row:=to_jsonb(a)||jsonb_build_object('status',desired,'payload',CASE WHEN desired IN ('SUCCEEDED','CLOSED') THEN '{}'::jsonb ELSE a.payload END,'available_time',CASE WHEN desired='RETRYABLE' THEN now_s ELSE 0 END,'lease_until',0,'lease_token','','last_error_code',CASE WHEN desired='RETRYABLE' THEN 'manual_retry_authorized' ELSE '' END,'processed_time',CASE WHEN desired='RETRYABLE' THEN 0 ELSE now_s END,'unknown_time',0,'update_time',now_s);
 receipt_row:=to_jsonb(jsonb_populate_record(NULL::public.wcb_action_decision_receipt_v231,jsonb_build_object('request_id',k,'reference',ref,'credential_hash',p_credential,'fingerprint',ref->>'fingerprint','corp_id',a.corp_id,'actor_id',(ref->>'actorId')::integer,'action_id',a.id,'action_key',a.action_key,'action_type',a.action_type,'version_before',v.version,'version_after',v.version+1,'operation',ref->>'operation','from_status',a.status,'to_status',desired,'normalized_hash',normalized_hash,'audit_id',audit_value,'transaction_id',txid_current(),'nonce',nonce_value,'reason',reason_value,'risk_accepted',(n->>'riskAccepted')::boolean,'provider_reference_hash',provider_hash,'add_time',now_s)));
 INSERT INTO public.wcb_action_decision_marker_v231(transaction_id,request_id,nonce,old_row,new_row,receipt_row) VALUES(txid_current(),k,nonce_value,to_jsonb(a),new_row,receipt_row);
 UPDATE public.work_contact_action_outbox SET status=desired,payload=CASE WHEN desired IN ('SUCCEEDED','CLOSED') THEN '{}'::jsonb ELSE a.payload END,available_time=CASE WHEN desired='RETRYABLE' THEN now_s ELSE 0 END,lease_until=0,lease_token='',last_error_code=CASE WHEN desired='RETRYABLE' THEN 'manual_retry_authorized' ELSE '' END,processed_time=CASE WHEN desired='RETRYABLE' THEN 0 ELSE now_s END,unknown_time=0,update_time=now_s WHERE id=a.id AND action_key=a.action_key AND status=a.status;
 IF NOT FOUND THEN RAISE EXCEPTION 'action decision fence lost' USING ERRCODE='23514';END IF;
 INSERT INTO public.wcb_action_decision_receipt_v231 SELECT (jsonb_populate_record(NULL::public.wcb_action_decision_receipt_v231,receipt_row)).*;
 DELETE FROM public.wcb_action_decision_marker_v231 WHERE transaction_id=txid_current() AND request_id=k AND nonce=nonce_value;
 IF NOT FOUND THEN RAISE EXCEPTION 'action marker fence lost' USING ERRCODE='23514';END IF;
 UPDATE public.wcb_action_reservation_v231 SET state='committed',committed_txid=txid_current() WHERE request_id=k AND state='reserved';
 IF NOT FOUND THEN RAISE EXCEPTION 'action reservation fence lost' USING ERRCODE='23514';END IF;
 RETURN jsonb_build_object('version',1,'kind','recorded','requestId',k::text,'fingerprint',ref->>'fingerprint','actionId',a.id,'actionKey',a.action_key,'actionVersionBefore',v.version,'actionVersionAfter',v.version+1,'operation',ref->>'operation','fromStatus',a.status,'toStatus',desired,'authorization','HOLD');
END $private$;
REVOKE ALL ON FUNCTION public.wcb_action_decide_private_v231(jsonb,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wcb_action_decide_private_v231(jsonb,text,text) TO ${o};
ALTER FUNCTION public.wcb_action_decide_private_v231(jsonb,text,text) OWNER TO ${p};
CREATE FUNCTION public.wcb_action_decide_v231(p_command_text text,p_wire_text text,p_credential text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $decide$
DECLARE c jsonb;r jsonb;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF (p_command_text IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'action command invalid' USING ERRCODE='22023';END IF;
 c:=p_command_text::jsonb;r:=public.wcb_action_reference_v231((c->'reference')::text);
 PERFORM public.wcb_action_decision_gates_v231(r->>'corpId');
 RETURN public.wcb_action_decide_private_v231(c,p_wire_text,p_credential);
END $decide$;
REVOKE ALL ON FUNCTION public.wcb_action_decide_v231(text,text,text) FROM PUBLIC;
ALTER FUNCTION public.wcb_action_decide_v231(text,text,text) OWNER TO ${o};
`;
}
