/** Source-only addition to the v220 candidate. A catalog transition must bind
 * the exact body, owner, ACL and dependent runtime models before installation. */
export function renderWelcomeListCandidate(owner:string):string {
 if(typeof owner!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(owner))throw Error('welcome_list_owner_invalid');
 return `
CREATE FUNCTION public.wcb_welcome_list_v224(p_corp text,p_page integer,p_limit integer,p_users jsonb,p_add_time text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $list$
DECLARE result jsonb; invalid_count bigint;
BEGIN
 PERFORM public.wcb_welcome_profile_v220();
 IF p_corp IS NULL OR p_corp !~ '^[A-Za-z0-9_-]{1,18}$' OR p_page IS NULL OR p_page<0 OR p_limit IS NULL OR p_limit<0 OR p_users IS NULL OR jsonb_typeof(p_users)<>'array' OR p_add_time IS NULL THEN RAISE EXCEPTION 'welcome list parameters invalid' USING ERRCODE='22023';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_users) v WHERE jsonb_typeof(v)<>'string') THEN RAISE EXCEPTION 'welcome list parameters invalid' USING ERRCODE='22023';END IF;
 -- The legacy add_time searcher's encoded implementation has not been established.
 IF p_add_time<>'' THEN RAISE EXCEPTION 'welcome time filter unavailable' USING ERRCODE='0A000';END IF;
 PERFORM public.wcb_welcome_gates_v220(p_corp);
 IF NOT EXISTS(SELECT 1 FROM public.work_channel_statistics_scope q WHERE q.corp_id COLLATE "C"=p_corp COLLATE "C" AND q.retired_at=0 AND q.maintenance_role_oid=(SELECT relowner FROM pg_class WHERE oid='public.work_callback_welcome_owner'::regclass)) THEN RAISE EXCEPTION 'welcome scope unavailable' USING ERRCODE='23514';END IF;
 WITH selected AS MATERIALIZED (
  SELECT w.*,o.revision,o.pin_digest,
   (o.revision<1 OR o.pin_digest IS DISTINCT FROM public.wcb_welcome_digest_v0190(w.id) OR EXISTS(SELECT 1 FROM public.wcb_welcome_tombstone_v220 t WHERE t.welcome_id=w.id) OR (w.attachments IS NOT NULL AND (w.attachments IS JSON VALUE) IS DISTINCT FROM true)) AS invalid
  FROM public.work_callback_welcome_owner o JOIN public.work_welcome w ON w.id=o.welcome_id
  WHERE o.corp_id COLLATE "C"=p_corp COLLATE "C" AND w.delete_time IS NULL
   AND (jsonb_array_length(p_users)=0 OR EXISTS(SELECT 1 FROM public.work_welcome_relation r WHERE r.welcome_id=w.id AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_users) u WHERE r.userid COLLATE "C"=u COLLATE "C")))
 ), paged AS MATERIALIZED (
  SELECT * FROM selected ORDER BY sort DESC,create_time DESC
  LIMIT CASE WHEN p_limit>0 THEN p_limit ELSE NULL END
  OFFSET CASE WHEN p_page>0 AND p_limit>0 THEN (p_page::bigint-1)*p_limit ELSE 0 END
 ), items AS (
  SELECT p.sort,p.create_time,p.id,jsonb_build_object('id',p.id,'type',p.type,'content',p.content,'attachments',CASE WHEN p.attachments IS NULL THEN 'null'::jsonb WHEN p.attachments IS JSON VALUE THEN p.attachments::jsonb ELSE 'null'::jsonb END,'sort',p.sort,'create_time',p.create_time,'update_time',p.update_time,'delete_time',p.delete_time,'revision',p.revision,'ownerDigest',p.pin_digest,'userList',COALESCE((SELECT jsonb_agg(jsonb_build_object('welcome_id',r.welcome_id,'userid',r.userid,'member',CASE WHEN m.userid IS NULL THEN NULL ELSE jsonb_build_object('userid',m.userid,'name',m.name) END) ORDER BY r.userid COLLATE "C",to_jsonb(r)::text COLLATE "C") FROM public.work_welcome_relation r LEFT JOIN public.work_member m ON m.userid COLLATE "C"=r.userid COLLATE "C" AND m.corp_id COLLATE "C"=p_corp COLLATE "C" WHERE r.welcome_id=p.id),'[]'::jsonb)) item
  FROM paged p
 )
 SELECT jsonb_build_object('version',1,'kind','welcome-list','list',COALESCE((SELECT jsonb_agg(item ORDER BY sort DESC,create_time DESC) FROM items),'[]'::jsonb),'count',count(*),'page',p_page,'limit',p_limit,'authorization','HOLD'), count(*) FILTER(WHERE invalid) INTO result,invalid_count FROM selected;
 IF invalid_count<>0 THEN RAISE EXCEPTION 'welcome list source invalid' USING ERRCODE='23514';END IF;
 RETURN result;
END $list$;
REVOKE ALL ON FUNCTION public.wcb_welcome_list_v224(text,integer,integer,jsonb,text) FROM PUBLIC;
ALTER FUNCTION public.wcb_welcome_list_v224(text,integer,integer,jsonb,text) OWNER TO "${owner}";
`;
}
