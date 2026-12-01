/** Uninstalled bootstrap. Corp is a deployment registration, not a request,
 * token, GUC or independently verified connection to enterprise configuration. */
export interface ChannelPurposeBinding {worker:string;workerOid:number;owner:string;ownerOid:number;corpId:string}
const ident=(s:string)=>{if(typeof s!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(s))throw Error('channel_purpose_binding');return s;};
const oid=(n:number)=>{if(!Number.isSafeInteger(n)||n<1||n>4294967295)throw Error('channel_purpose_binding');return n;};
export function renderChannelPurposeContext(i:ChannelPurposeBinding):string{
 const worker=ident(i.worker),owner=ident(i.owner),workerOid=oid(i.workerOid),ownerOid=oid(i.ownerOid),corp=i.corpId;
 if(worker===owner||workerOid===ownerOid||typeof corp!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(corp))throw Error('channel_purpose_binding');
 return `
CREATE TABLE public.wcb_channel_purpose_scope_candidate_v1 (
 worker_name name PRIMARY KEY,worker_oid oid NOT NULL UNIQUE,corp_id text COLLATE "C" NOT NULL,
 CHECK(worker_name='${worker}'::name AND worker_oid=${workerOid}::oid AND corp_id COLLATE "C"='${corp}' COLLATE "C")
);
INSERT INTO public.wcb_channel_purpose_scope_candidate_v1(worker_name,worker_oid,corp_id) VALUES ('${worker}',${workerOid}::oid,'${corp}');
CREATE FUNCTION public.wcb_channel_purpose_scope_immutable_candidate_v1() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $immutable$
BEGIN RAISE EXCEPTION 'scope is immutable' USING ERRCODE='42501'; END $immutable$;
CREATE TRIGGER wcb_channel_purpose_scope_immutable BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.wcb_channel_purpose_scope_candidate_v1 FOR EACH STATEMENT EXECUTE FUNCTION public.wcb_channel_purpose_scope_immutable_candidate_v1();
CREATE FUNCTION public.wcb_channel_purpose_context_candidate_v1() RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $context$
DECLARE v_corp text;v_count bigint;
BEGIN
 PERFORM public.wcb_hold_queue_profile_candidate_v1();
 IF session_user<>'${worker}' OR current_user<>'${owner}' OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=session_user AND oid=${workerOid}::oid AND rolcanlogin)
  OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND oid=${ownerOid}::oid AND NOT rolcanlogin) THEN RAISE EXCEPTION 'purpose identity unavailable' USING ERRCODE='42501'; END IF;
 SELECT count(*),min(corp_id COLLATE "C") INTO v_count,v_corp FROM public.wcb_channel_purpose_scope_candidate_v1 WHERE worker_name=session_user::name AND worker_oid=${workerOid}::oid;
 IF v_count<>1 OR v_corp IS NULL OR v_corp COLLATE "C"<>'${corp}' COLLATE "C" THEN RAISE EXCEPTION 'purpose scope unavailable' USING ERRCODE='42501'; END IF;
 RETURN pg_catalog.jsonb_build_object('version',1,'kind','registered','corpId',v_corp,'authorization','HOLD');
END $context$;
REVOKE ALL ON public.wcb_channel_purpose_scope_candidate_v1 FROM PUBLIC;
REVOKE ALL ON FUNCTION public.wcb_channel_purpose_scope_immutable_candidate_v1() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.wcb_channel_purpose_context_candidate_v1() FROM PUBLIC;
ALTER TABLE public.wcb_channel_purpose_scope_candidate_v1 OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_purpose_scope_immutable_candidate_v1() OWNER TO "${owner}";
ALTER FUNCTION public.wcb_channel_purpose_context_candidate_v1() OWNER TO "${owner}";
`;
}
