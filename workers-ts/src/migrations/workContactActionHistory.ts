/** Uninstalled partial history. Old audit ownership is not established here. */
export function renderContactActionHistoryCandidate(owner:string):string {
 if(typeof owner!=='string'||!/^[a-z_][a-z0-9_]{0,62}$/.test(owner))throw Error('action_history_owner_invalid');
 return `
CREATE FUNCTION public.wcb_action_history_v233(p_corp text,p_action integer,p_action_key text,p_query jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $history$
DECLARE v_page integer;v_limit integer;v_result jsonb;v_count bigint;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_action IS NULL OR p_action<1 OR p_action_key IS NULL OR p_action_key !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_query) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'action history input invalid' USING ERRCODE='22023';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_query))<>3 OR NOT (p_query ?& ARRAY['page','limit','coverage']) OR p_query->'coverage' IS DISTINCT FROM '"decision-receipts-only"'::jsonb OR jsonb_typeof(p_query->'page') IS DISTINCT FROM 'number' OR COALESCE(p_query->>'page','') !~ '^[1-9][0-9]{0,5}$' OR jsonb_typeof(p_query->'limit') IS DISTINCT FROM 'number' OR COALESCE(p_query->>'limit','') !~ '^[1-9][0-9]{0,2}$' THEN RAISE EXCEPTION 'action history query invalid' USING ERRCODE='22023';END IF;
 v_page:=(p_query->>'page')::integer;v_limit:=(p_query->>'limit')::integer;
 IF v_page>100000 OR v_limit>100 THEN RAISE EXCEPTION 'action history query invalid' USING ERRCODE='22023';END IF;
 PERFORM public.wcb_action_decision_gates_v231(p_corp);
 PERFORM public.wcb_action_read_bridge_v229(p_corp,'history-scope','{}'::jsonb);
 WITH selected AS MATERIALIZED (
  SELECT r.* FROM public.wcb_action_decision_receipt_v231 r WHERE r.corp_id COLLATE "C"=p_corp COLLATE "C" AND r.action_id=p_action AND r.action_key COLLATE "C"=p_action_key COLLATE "C"
 ), paged AS MATERIALIZED (
  SELECT * FROM selected ORDER BY add_time DESC,audit_id::text COLLATE "C" ASC LIMIT v_limit OFFSET ((v_page::bigint-1)*v_limit)
 )
 SELECT jsonb_build_object('version',1,'kind','action-history','coverage','decision-receipts-only','legacyAvailability','unavailable','corpId',p_corp,'actionId',p_action,'actionKey',p_action_key,'page',v_page,'limit',v_limit,'count',count(*),'rows',COALESCE((SELECT jsonb_agg(jsonb_build_object(
 'sourceKind','decision_receipt','sourceId',p.audit_id::text,'tieKey','decision_receipt:'||p.audit_id::text,'corpId',p.corp_id,'actorId',p.actor_id,'actionId',p.action_id,'actionKey',p.action_key,'actionType',p.action_type,'versionBefore',p.version_before,'versionAfter',p.version_after,'requestKey',p.request_id::text,'requestHash',p.normalized_hash,'wireFingerprint',p.fingerprint,'operation',p.operation,'fromStatus',p.from_status,'toStatus',p.to_status,'reason',p.reason,'riskAccepted',p.risk_accepted,'providerReferenceHash',p.provider_reference_hash,'occurredAt',p.add_time) ORDER BY p.add_time DESC,p.audit_id::text COLLATE "C" ASC) FROM paged p),'[]'::jsonb),'authorization','HOLD'),count(*) INTO v_result,v_count FROM selected;
 IF v_count>2147483647 THEN RAISE EXCEPTION 'action history count exceeds supported range' USING ERRCODE='22003';END IF;
 RETURN v_result;
END $history$;
REVOKE ALL ON FUNCTION public.wcb_action_history_v233(text,integer,text,jsonb) FROM PUBLIC;
ALTER FUNCTION public.wcb_action_history_v233(text,integer,text,jsonb) OWNER TO "${owner}";
`;
}
