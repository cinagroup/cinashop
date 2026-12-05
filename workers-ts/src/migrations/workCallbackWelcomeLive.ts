/** Uninstalled worker-only transient welcome access; no delivery permit. */
export interface LiveBinding {database:string;databaseOid:number;worker:string;workerOid:number;owner:string;ownerOid:number}
const ident=(x:string):string=>{if(typeof x!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(x))throw Error('live_binding_invalid');return x;};
const oid=(x:number):number=>{if(!Number.isSafeInteger(x)||x<1||x>4294967295)throw Error('live_binding_invalid');return x;};
export function renderWelcomeLiveCandidate(v:LiveBinding):string {
 const db=ident(v.database),worker=ident(v.worker),owner=ident(v.owner),dbOid=oid(v.databaseOid),workerOid=oid(v.workerOid),ownerOid=oid(v.ownerOid);
 if(worker===owner||workerOid===ownerOid)throw Error('live_binding_invalid');
 return `
CREATE FUNCTION public.wcb_channel_welcome_live_candidate_v1(p_hold_id uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $live$
DECLARE rec jsonb; r jsonb; h public.wcb_channel_hold_candidate_v1%ROWTYPE; pin public.wcb_channel_hold_source_candidate_v1%ROWTYPE; e public.work_callback_event%ROWTYPE; name_value text; code_value text; now_s bigint;
BEGIN
 IF p_hold_id IS NULL THEN RAISE EXCEPTION 'live welcome unavailable' USING ERRCODE='22023'; END IF;
 IF NOT (pg_catalog.current_database()='${db}' AND (SELECT oid FROM pg_catalog.pg_database WHERE datname=pg_catalog.current_database())=${dbOid}::oid
  AND session_user='${worker}' AND current_user='${owner}'
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_roles x WHERE x.oid=${workerOid}::oid AND x.rolname=session_user AND x.rolcanlogin AND NOT(x.rolsuper OR x.rolcreatedb OR x.rolcreaterole OR x.rolinherit OR x.rolreplication OR x.rolbypassrls) AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members WHERE member=x.oid OR roleid=x.oid))
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_roles x WHERE x.oid=${ownerOid}::oid AND x.rolname=current_user AND NOT x.rolcanlogin AND NOT(x.rolsuper OR x.rolcreatedb OR x.rolcreaterole OR x.rolinherit OR x.rolreplication OR x.rolbypassrls) AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members WHERE member=x.oid OR roleid=x.oid)))
  OR pg_catalog.current_setting('role')<>'none' OR pg_catalog.current_setting('server_version_num')::integer/10000<>16
  OR pg_catalog.current_setting('server_encoding')<>'UTF8' OR pg_catalog.current_setting('transaction_isolation')<>'read committed'
  OR pg_catalog.current_setting('transaction_read_only')<>'off' OR pg_catalog.current_setting('session_replication_role')<>'origin'
  OR (SELECT setting::bigint NOT BETWEEN 1 AND 5000 FROM pg_catalog.pg_settings WHERE name='statement_timeout')
  OR (SELECT setting::bigint NOT BETWEEN 1 AND 1000 FROM pg_catalog.pg_settings WHERE name='lock_timeout')
  OR (SELECT setting::bigint NOT BETWEEN 1 AND 5000 FROM pg_catalog.pg_settings WHERE name='idle_in_transaction_session_timeout') THEN
  RAISE EXCEPTION 'recipient requires bound worker transaction' USING ERRCODE='42501'; END IF;
 rec:=public.wcb_channel_recipient_candidate_v1(p_hold_id);
 SELECT * INTO STRICT h FROM public.wcb_channel_hold_candidate_v1 WHERE hold_id=p_hold_id FOR UPDATE;
 IF rec->'version' IS DISTINCT FROM '1'::jsonb OR rec->>'holdId' IS DISTINCT FROM p_hold_id::text
  OR rec->>'authorization' IS DISTINCT FROM 'HOLD' OR rec->'requiresTrustedTransactionVerification' IS DISTINCT FROM 'true'::jsonb
  OR rec->>'corpId' IS DISTINCT FROM h.corp_id OR rec->'eventId' IS DISTINCT FROM pg_catalog.to_jsonb(h.event_id) THEN RAISE EXCEPTION 'live identity mismatch' USING ERRCODE='23514'; END IF;
 IF rec->>'kind'='unavailable' AND rec->>'reason' IN ('source_held','client_unavailable') THEN
  RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason',rec->>'reason','authorization','HOLD');
 END IF;
 IF rec->>'kind' IS DISTINCT FROM 'resolved' OR rec->>'externalUserId' IS DISTINCT FROM h.external_user_id OR rec->>'memberUserId' IS DISTINCT FROM h.member_user_id THEN RAISE EXCEPTION 'live identity mismatch' USING ERRCODE='23514'; END IF;
 r:=public.wcb_channel_hold_resume_candidate_v1(pg_catalog.jsonb_build_object('version',1,'corpId',h.corp_id,'eventId',h.event_id)::text);
 IF pg_catalog.jsonb_typeof(r) IS DISTINCT FROM 'object' OR NOT (r ?& ARRAY['version','kind','corpId','eventId','eventKey','channelId','welcome','tags','clientProjection','decisionId','operationId','authorRevision','appliedRevision','authorHash','desiredHash','resultHash','outcomeHash','ownedConfigId','attemptNo'])
  OR (SELECT count(*) FROM pg_catalog.jsonb_object_keys(r))<>19 OR r->'version' IS DISTINCT FROM '1'::jsonb OR r->'kind' IS DISTINCT FROM pg_catalog.to_jsonb('source_ready'::text)
  OR r->'decisionId' IS DISTINCT FROM pg_catalog.to_jsonb(p_hold_id::text) OR r->'eventKey' IS DISTINCT FROM pg_catalog.to_jsonb(h.event_key::text)
  OR r->'corpId' IS DISTINCT FROM pg_catalog.to_jsonb(h.corp_id::text) OR r->'eventId' IS DISTINCT FROM pg_catalog.to_jsonb(h.event_id) OR r->'channelId' IS DISTINCT FROM pg_catalog.to_jsonb(h.channel_id)
  OR (r->'welcome' IS DISTINCT FROM pg_catalog.to_jsonb('pending'::text) AND r->'welcome' IS DISTINCT FROM pg_catalog.to_jsonb('expired'::text))
  OR r->'tags' IS DISTINCT FROM pg_catalog.to_jsonb('pending'::text) OR r->'clientProjection' IS DISTINCT FROM pg_catalog.to_jsonb('independent'::text) THEN
  RAISE EXCEPTION 'live identity mismatch' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT pin FROM public.wcb_channel_hold_source_candidate_v1 WHERE hold_id=p_hold_id;
 IF ROW(pin.event_id,pin.corp_id,pin.channel_id) IS DISTINCT FROM ROW(h.event_id,h.corp_id,h.channel_id)
  OR r->'operationId' IS DISTINCT FROM pg_catalog.to_jsonb(pin.operation_id::text) OR r->'authorRevision' IS DISTINCT FROM pg_catalog.to_jsonb(pin.author_revision)
  OR r->'appliedRevision' IS DISTINCT FROM pg_catalog.to_jsonb(pin.applied_revision) OR r->'authorHash' IS DISTINCT FROM pg_catalog.to_jsonb(pin.author_hash::text)
  OR r->'desiredHash' IS DISTINCT FROM pg_catalog.to_jsonb(pin.desired_hash::text) OR r->'resultHash' IS DISTINCT FROM pg_catalog.to_jsonb(pin.result_hash::text)
  OR r->'outcomeHash' IS DISTINCT FROM pg_catalog.to_jsonb(pin.outcome_hash::text) OR r->'ownedConfigId' IS DISTINCT FROM pg_catalog.to_jsonb(pin.owned_config_id::text)
  OR r->'attemptNo' IS DISTINCT FROM pg_catalog.to_jsonb(pin.attempt_no) THEN RAISE EXCEPTION 'live pin mismatch' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT e FROM public.work_callback_event WHERE id=h.event_id AND corp_id=h.corp_id FOR UPDATE;
 IF ROW(e.id,e.event_key,e.payload_hash,e.subject_key_hash,e.corp_id,e.event_time,e.sequence_rank,e.received_time,e.statistics_generation,e.statistics_activation_id)
 IS DISTINCT FROM ROW(h.event_id,h.event_key,h.payload_hash,h.subject_key_hash,h.corp_id,h.event_time,h.sequence_rank,h.received_time,h.statistics_generation,h.statistics_activation_id) THEN RAISE EXCEPTION 'live identity mismatch' USING ERRCODE='23514'; END IF;
 now_s:=pg_catalog.floor(extract(epoch FROM pg_catalog.clock_timestamp()))::bigint;
 IF now_s<h.received_time OR now_s<1 THEN RAISE EXCEPTION 'live clock invalid' USING ERRCODE='23514'; END IF;
 IF now_s>=h.received_time::bigint+20 OR h.welcome_expired_at IS NOT NULL THEN RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','expired','authorization','HOLD'); END IF;
 IF e.payload_redacted_time IS DISTINCT FROM 0 THEN RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','redacted','authorization','HOLD'); END IF;
 IF e.payload->>'State' IS DISTINCT FROM h.state_token OR e.change_type IS DISTINCT FROM 'add_external_contact' THEN RAISE EXCEPTION 'live identity mismatch' USING ERRCODE='23514'; END IF;
 IF pg_catalog.jsonb_typeof(e.payload->'WelcomeCode') IS DISTINCT FROM 'string' THEN RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','missing','authorization','HOLD'); END IF;
 code_value:=public.wcb_client_trim_v0190(e.payload->>'WelcomeCode');
 IF code_value IS NULL OR code_value='' OR pg_catalog.octet_length(code_value)>512 OR code_value ~ ('['||pg_catalog.chr(1)||'-'||pg_catalog.chr(31)||pg_catalog.chr(127)||']') THEN RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','missing','authorization','HOLD'); END IF;
 SELECT COALESCE(c.name,'') INTO STRICT name_value FROM public.work_client_current c WHERE c.id=(rec->>'clientId')::integer AND c.corp_id COLLATE "C"=h.corp_id COLLATE "C" AND c.external_userid COLLATE "C"=h.external_user_id COLLATE "C" AND c.lifecycle_state='ACTIVE' FOR UPDATE;
 now_s:=pg_catalog.floor(extract(epoch FROM pg_catalog.clock_timestamp()))::bigint;
 IF now_s>=h.received_time::bigint+20 THEN RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','expired','authorization','HOLD'); END IF;
 RETURN pg_catalog.jsonb_build_object('version',1,'kind','live','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'eventKey',h.event_key,'stateToken',h.state_token,'changeType',e.change_type,'receivedTime',h.received_time,'dbNow',now_s,'recipient',rec,'customerName',name_value,'receipt',r,'code',code_value,'authorization','HOLD');
END $live$;
REVOKE ALL ON FUNCTION public.wcb_channel_welcome_live_candidate_v1(uuid) FROM PUBLIC;
ALTER FUNCTION public.wcb_channel_welcome_live_candidate_v1(uuid) OWNER TO "${owner}";
`;
}
