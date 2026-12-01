/** Private catalog check shared by action decision reserve/write/recovery.
 * Native installed role/catalog state remains uncommissioned. */
export function renderContactActionCatalogCandidate(owner:string,processOwner:string):string {
 for(const name of [owner,processOwner])if(typeof name!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(name))throw Error('action_catalog_owner_invalid');
 if(owner===processOwner)throw Error('action_catalog_distinct_owner_required');
 return `
CREATE FUNCTION public.wcb_action_catalog_v231() RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $catalog$
BEGIN
 IF current_user IS DISTINCT FROM '${processOwner}' OR current_setting('role',true) IS DISTINCT FROM 'none' OR current_setting('session_replication_role') IS DISTINCT FROM 'origin' THEN RAISE EXCEPTION 'action catalog context unavailable' USING ERRCODE='23514';END IF;
 IF public.wcb_runtime_ok_v0189() IS DISTINCT FROM true OR public.wcb_action_runtime_ok_v0194() IS DISTINCT FROM true OR public.wcb_other_runtime_ok_v0195() IS DISTINCT FROM true THEN RAISE EXCEPTION 'action catalog unavailable' USING ERRCODE='23514';END IF;
END $catalog$;
REVOKE ALL ON FUNCTION public.wcb_action_catalog_v231() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wcb_action_catalog_v231() TO "${owner}";
ALTER FUNCTION public.wcb_action_catalog_v231() OWNER TO "${processOwner}";
`;
}
