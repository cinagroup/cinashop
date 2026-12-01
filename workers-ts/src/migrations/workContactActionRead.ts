/** Uninstalled read-only source; snapshot hashes do not grant authority.
 * VOLATILE gives each internal projection a query snapshot after the outer
 * wrapper gates. Native timing, role provenance and all-writer fencing remain
 * unproven; context plus digest are only a captured read observation. */
export function renderContactActionReadCandidate(owner:string,processOwner:string):string {
 for(const x of [owner,processOwner])if(typeof x!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(x))throw Error('contact_action_read_owner_invalid');
 if(owner===processOwner)throw Error('contact_action_read_distinct_owner_required');
 const gates=`PERFORM pg_advisory_xact_lock(731746,4);
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-channel-statistics-maintenance:v0188',0)) THEN RAISE EXCEPTION 'action maintenance gate unavailable' USING ERRCODE='55P03'; END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-worker-maintenance:v0189',0)) THEN RAISE EXCEPTION 'action maintenance gate unavailable' USING ERRCODE='55P03'; END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-client-maintenance:v0190',0)) THEN RAISE EXCEPTION 'action maintenance gate unavailable' USING ERRCODE='55P03'; END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-directory-maintenance:v0191',0)) THEN RAISE EXCEPTION 'action maintenance gate unavailable' USING ERRCODE='55P03'; END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-group-chat-maintenance:v0192',0)) THEN RAISE EXCEPTION 'action maintenance gate unavailable' USING ERRCODE='55P03'; END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-external-tag-maintenance:v0193',0)) THEN RAISE EXCEPTION 'action maintenance gate unavailable' USING ERRCODE='55P03'; END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-contact-action-maintenance:v0194',0)) THEN RAISE EXCEPTION 'action maintenance gate unavailable' USING ERRCODE='55P03'; END IF;
 IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('work-callback-other-maintenance:v0195',0)) THEN RAISE EXCEPTION 'action maintenance gate unavailable' USING ERRCODE='55P03'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('work-channel-statistics:'||p_corp,0));`;
 return `
CREATE FUNCTION public.wcb_action_read_bridge_v229(p_corp text,p_purpose text,p_query jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $bridge$
DECLARE v_page integer;v_limit integer;v_status text;v_type text;result jsonb;total bigint; v_action integer; snap record;
 action_row public.work_contact_action_outbox%ROWTYPE;event_row public.work_callback_event%ROWTYPE;outbox_row public.work_callback_outbox%ROWTYPE;lease_row public.work_contact_action_lease%ROWTYPE;scope_row public.work_channel_statistics_scope%ROWTYPE;policy_row public.work_callback_worker_policy%ROWTYPE;v_version integer;ops jsonb:='[]'::jsonb;state_text text;state_hash text;
BEGIN
 IF current_user IS DISTINCT FROM '${processOwner}' OR current_setting('role',true) IS DISTINCT FROM 'none' OR p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR jsonb_typeof(p_query) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'action read invalid' USING ERRCODE='22023';END IF;
 IF public.wcb_runtime_ok_v0189() IS DISTINCT FROM true OR public.wcb_action_runtime_ok_v0194() IS DISTINCT FROM true OR public.wcb_other_runtime_ok_v0195() IS DISTINCT FROM true THEN RAISE EXCEPTION 'action catalog unavailable' USING ERRCODE='23514';END IF;
 IF p_purpose='history-scope' THEN
 IF p_query IS DISTINCT FROM '{}'::jsonb THEN RAISE EXCEPTION 'action history scope query invalid' USING ERRCODE='22023';END IF;
 IF public.wcs_config_scalar_v0188('wechat_work_corpid') IS DISTINCT FROM p_corp OR NOT EXISTS(SELECT 1 FROM public.work_channel_statistics_scope q WHERE q.corp_id COLLATE "C"=p_corp COLLATE "C" AND q.retired_at=0) THEN RAISE EXCEPTION 'action scope unavailable' USING ERRCODE='23514';END IF;
 RETURN jsonb_build_object('authorization','HOLD');
 ELSIF p_purpose='list' THEN
 IF (SELECT count(*) FROM jsonb_object_keys(p_query))<>5 OR NOT (p_query ?& ARRAY['version','page','limit','status','actionType']) OR p_query->'version' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(p_query->'page') IS DISTINCT FROM 'number' OR COALESCE(p_query->>'page','') !~ '^[1-9][0-9]{0,5}$' OR jsonb_typeof(p_query->'limit') IS DISTINCT FROM 'number' OR COALESCE(p_query->>'limit','') !~ '^[1-9][0-9]{0,2}$' OR jsonb_typeof(p_query->'status') NOT IN ('null','string') OR jsonb_typeof(p_query->'actionType') NOT IN ('null','string') THEN RAISE EXCEPTION 'action list invalid' USING ERRCODE='22023';END IF;
 v_page:=(p_query->>'page')::integer;v_limit:=(p_query->>'limit')::integer;v_status:=p_query->>'status';v_type:=p_query->>'actionType';
 IF v_page>100000 OR v_limit>100 OR (v_status IS NOT NULL AND v_status NOT IN ('PENDING','ENQUEUING','ENQUEUED','PROCESSING','RETRYABLE','SUCCEEDED','SKIPPED','EXPIRED','UNKNOWN','DEAD','CLOSED')) OR (v_type IS NOT NULL AND v_type NOT IN ('WELCOME_SEND','AUTO_TAG','CLIENT_UID_LINK')) THEN RAISE EXCEPTION 'action list invalid' USING ERRCODE='22023';END IF;
 IF public.wcs_config_scalar_v0188('wechat_work_corpid') IS DISTINCT FROM p_corp OR NOT EXISTS(SELECT 1 FROM public.work_channel_statistics_scope q WHERE q.corp_id COLLATE "C"=p_corp COLLATE "C" AND q.retired_at=0) THEN RAISE EXCEPTION 'action scope unavailable' USING ERRCODE='23514';END IF;
 WITH selected AS MATERIALIZED (
  SELECT x.id,x.action_type,x.status,x.attempt_count,x.dispatch_count,x.deadline_time,x.last_error_code,x.provider_code,x.processed_time,x.update_time
  FROM public.work_contact_action_outbox x WHERE x.corp_id COLLATE "C"=p_corp COLLATE "C" AND (v_status IS NULL OR x.status=v_status) AND (v_type IS NULL OR x.action_type=v_type)
 ), paged AS MATERIALIZED (
  SELECT * FROM selected ORDER BY update_time DESC,id DESC LIMIT v_limit OFFSET ((v_page::bigint-1)*v_limit)
 )
 SELECT jsonb_build_object('version',1,'kind','action-list','list',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'actionType',p.action_type,'status',p.status,'attemptCount',p.attempt_count,'dispatchCount',p.dispatch_count,'deadlineTime',p.deadline_time,'lastErrorCode',p.last_error_code,'providerCode',p.provider_code,'processedTime',p.processed_time,'updateTime',p.update_time) ORDER BY p.update_time DESC,p.id DESC) FROM paged p),'[]'::jsonb),'count',count(*),'page',v_page,'limit',v_limit,'authorization','HOLD'), count(*) INTO result,total FROM selected;
 IF total>2147483647 THEN RAISE EXCEPTION 'action list exceeds supported count' USING ERRCODE='22003';END IF;
 RETURN result;
 ELSIF p_purpose='context' THEN
 IF (SELECT count(*) FROM jsonb_object_keys(p_query))<>1 OR NOT (p_query ? 'actionId') OR jsonb_typeof(p_query->'actionId') IS DISTINCT FROM 'number' OR COALESCE(p_query->>'actionId','') !~ '^[1-9][0-9]{0,9}$' OR length(p_query->>'actionId')>10 OR (p_query->>'actionId')::numeric>2147483647 THEN RAISE EXCEPTION 'action context invalid' USING ERRCODE='22023';END IF;
 v_action:=(p_query->>'actionId')::integer;
 SELECT q AS action, e AS event, o AS callback_outbox, l AS lease, sc AS scope, pol AS policy, av.version AS action_version INTO STRICT snap
 FROM public.work_contact_action_outbox q
 JOIN public.wcb_action_version_v230 av ON av.action_id=q.id AND av.action_key=q.action_key AND av.corp_id=q.corp_id AND NOT av.tombstone AND av.version>=1
 JOIN public.work_callback_event e ON e.id=q.event_id
 JOIN public.work_callback_outbox o ON o.event_id=q.event_id AND o.event_key=q.event_key
 JOIN public.work_channel_statistics_scope sc ON sc.corp_id=q.corp_id AND sc.retired_at=0
 JOIN public.work_callback_worker_policy pol ON pol.corp_id=sc.corp_id AND pol.generation=sc.generation AND pol.activation_id=sc.activation_id
 LEFT JOIN public.work_contact_action_lease l ON l.action_id=q.id
 WHERE q.id=v_action AND q.corp_id COLLATE "C"=p_corp COLLATE "C"
 AND public.wcs_config_scalar_v0188('wechat_work_corpid')=p_corp
 AND public.wcb_action_source_valid_v0194(q,p_corp,sc.generation,sc.activation_id,false);
 v_version:=snap.action_version;action_row:=snap.action;event_row:=snap.event;outbox_row:=snap.callback_outbox;lease_row:=snap.lease;scope_row:=snap.scope;policy_row:=snap.policy;
 IF lease_row.action_id IS NOT NULL AND (ROW(lease_row.action_key,lease_row.event_id,lease_row.event_key,lease_row.corp_id,lease_row.client_id,lease_row.generation,lease_row.activation_id,lease_row.payload_hash,lease_row.attempt_count) IS DISTINCT FROM ROW(action_row.action_key,action_row.event_id,action_row.event_key,action_row.corp_id,action_row.client_id,scope_row.generation,scope_row.activation_id,action_row.payload_hash,action_row.attempt_count) OR lease_row.source_payload_hash IS DISTINCT FROM event_row.payload_hash OR lease_row.source_subject_key_hash IS DISTINCT FROM event_row.subject_key_hash OR lease_row.source_event_time IS DISTINCT FROM event_row.event_time OR lease_row.source_sequence_rank IS DISTINCT FROM event_row.sequence_rank OR lease_row.lease_version<1) THEN RAISE EXCEPTION 'action lease unavailable' USING ERRCODE='23514';END IF;
 IF action_row.status='UNKNOWN' THEN ops:=CASE WHEN action_row.action_type='WELCOME_SEND' THEN '["CONFIRM_SUCCEEDED","CLOSE"]'::jsonb ELSE '["CONFIRM_SUCCEEDED","RETRY_WITH_RISK","CLOSE"]'::jsonb END;
 ELSIF action_row.status='DEAD' THEN ops:=CASE WHEN action_row.action_type='WELCOME_SEND' THEN '["CLOSE"]'::jsonb ELSE '["RETRY_WITH_RISK","CLOSE"]'::jsonb END;END IF;
 -- PostgreSQL jsonb text is the declared encoding; it is not JS JSON.stringify.
 state_text:=jsonb_build_array(1,p_corp,action_row.id,action_row.action_key,v_version,action_row.action_type,action_row.status,action_row.event_id,action_row.event_key,action_row.client_id,action_row.payload_hash,action_row.attempt_count,action_row.dispatch_count,action_row.deadline_time,action_row.available_time,action_row.lease_until,action_row.lease_token,action_row.last_error_code,action_row.provider_code,action_row.processed_time,action_row.unknown_time,action_row.add_time,action_row.update_time,event_row.payload_hash,event_row.subject_key_hash,event_row.event_time,event_row.sequence_rank,event_row.payload_redacted_time,event_row.statistics_generation,event_row.statistics_activation_id,outbox_row.id,outbox_row.status,policy_row.revision,lease_row.lease_version,lease_row.phase,lease_row.nonce,lease_row.lease_until,lease_row.policy_revision,lease_row.authority_version,lease_row.attempt_count)::text;
 state_hash:=encode(sha256(convert_to('cinashop.contact-action.observation.v230'||chr(10)||state_text,'UTF8')),'hex');
 RETURN jsonb_build_object('version',1,'kind','action-context','corpId',p_corp,'actionId',action_row.id,'actionKey',action_row.action_key,'actionVersion',v_version,'actionType',action_row.action_type,'status',action_row.status,'attemptCount',action_row.attempt_count,'dispatchCount',action_row.dispatch_count,'updateTime',action_row.update_time,'leaseVersion',lease_row.lease_version,'candidateOperations',ops,'observedStateHash',state_hash,'authorization','HOLD');
 ELSE RAISE EXCEPTION 'action read kind invalid' USING ERRCODE='22023'; END IF;
END $bridge$;
REVOKE ALL ON FUNCTION public.wcb_action_read_bridge_v229(text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wcb_action_read_bridge_v229(text,text,jsonb) TO "${owner}";
ALTER FUNCTION public.wcb_action_read_bridge_v229(text,text,jsonb) OWNER TO "${processOwner}";
CREATE FUNCTION public.wcb_action_list_v229(p_corp text,p_query jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $list$
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' THEN RAISE EXCEPTION 'action corp invalid' USING ERRCODE='22023';END IF;
 ${gates}
 RETURN public.wcb_action_read_bridge_v229(p_corp,'list',p_query);
END $list$;
CREATE FUNCTION public.wcb_action_context_v229(p_corp text,p_action integer) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $context$
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_action IS NULL OR p_action<1 THEN RAISE EXCEPTION 'action context invalid' USING ERRCODE='22023';END IF;
 ${gates}
 RETURN public.wcb_action_read_bridge_v229(p_corp,'context',jsonb_build_object('actionId',p_action));
END $context$;
REVOKE ALL ON FUNCTION public.wcb_action_list_v229(text,jsonb),public.wcb_action_context_v229(text,integer) FROM PUBLIC;
ALTER FUNCTION public.wcb_action_list_v229(text,jsonb) OWNER TO "${owner}";
ALTER FUNCTION public.wcb_action_context_v229(text,integer) OWNER TO "${owner}";
`;
}
