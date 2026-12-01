/** Uninstalled source observation. Missing selection authority stays HOLD. */
export interface InheritedBinding {database:string;databaseOid:number;worker:string;workerOid:number;owner:string;ownerOid:number}
const ident=(x:string):string=>{if(typeof x!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(x))throw Error('welcome_material_binding_invalid');return x;};
const oid=(x:number):number=>{if(!Number.isSafeInteger(x)||x<1||x>4294967295)throw Error('welcome_material_binding_invalid');return x;};
export function renderInheritedSelectionCandidate(v:InheritedBinding):string {
 const db=ident(v.database),worker=ident(v.worker),owner=ident(v.owner),dbOid=oid(v.databaseOid),workerOid=oid(v.workerOid),ownerOid=oid(v.ownerOid);
 if(worker===owner||workerOid===ownerOid)throw Error('welcome_material_binding_invalid');
 return `
CREATE FUNCTION public.wcb_channel_inherited_selection_candidate_v1(p_hold_id uuid) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $material$
DECLARE hint public.wcb_channel_hold_candidate_v1%ROWTYPE;h public.wcb_channel_hold_candidate_v1%ROWTYPE;pin public.wcb_channel_hold_source_candidate_v1%ROWTYPE;env jsonb;r jsonb;raw_author text;author_value jsonb; inventory jsonb; winner jsonb; candidate_count integer; top_count integer; branch text; snapshot_hash text; snapshot_text text;
BEGIN
 IF p_hold_id IS NULL THEN RAISE EXCEPTION 'selection reference invalid' USING ERRCODE='22023'; END IF;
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
 SELECT * INTO hint FROM public.wcb_channel_hold_candidate_v1 WHERE hold_id=p_hold_id;
 IF hint.hold_id IS NULL THEN RAISE EXCEPTION 'selection reference unavailable' USING ERRCODE='23514'; END IF;
 -- Reader acquires V7's full source chain and returns the original stored text.
 env:=public.wcb_channel_hold_read_candidate_v1(pg_catalog.jsonb_build_object('version',1,'corpId',hint.corp_id,'eventId',hint.event_id)::text);
 IF pg_catalog.jsonb_typeof(env) IS DISTINCT FROM 'object' OR env->'version' IS DISTINCT FROM '1'::jsonb OR (env->>'kind' IS DISTINCT FROM 'held' AND env->>'kind' IS DISTINCT FROM 'source_ready') THEN RAISE EXCEPTION 'selection reader mismatch' USING ERRCODE='23514'; END IF;
 IF env->>'kind'='held' THEN
  IF NOT (env ?& ARRAY['version','kind','receipt']) OR (SELECT count(*) FROM pg_catalog.jsonb_object_keys(env))<>3 THEN RAISE EXCEPTION 'selection reader mismatch' USING ERRCODE='23514'; END IF;
 ELSE
  IF NOT (env ?& ARRAY['version','kind','receipt','recipient','event','source','attempt','operation','binding','authorization']) OR (SELECT count(*) FROM pg_catalog.jsonb_object_keys(env))<>10 THEN RAISE EXCEPTION 'selection reader mismatch' USING ERRCODE='23514'; END IF;
 END IF;
 r:=env->'receipt';
 IF pg_catalog.jsonb_typeof(r) IS DISTINCT FROM 'object' OR NOT (r ?& ARRAY['version','kind','corpId','eventId','eventKey','channelId','welcome','tags','clientProjection','decisionId','operationId','authorRevision','appliedRevision','authorHash','desiredHash','resultHash','outcomeHash','ownedConfigId','attemptNo']) OR (SELECT count(*) FROM pg_catalog.jsonb_object_keys(r))<>19
  OR r->'version' IS DISTINCT FROM '1'::jsonb OR r->'kind' IS DISTINCT FROM env->'kind' OR r->'decisionId' IS DISTINCT FROM pg_catalog.to_jsonb(p_hold_id::text)
  OR r->'corpId' IS DISTINCT FROM pg_catalog.to_jsonb(hint.corp_id::text) OR r->'eventId' IS DISTINCT FROM pg_catalog.to_jsonb(hint.event_id)
  OR r->'channelId' IS DISTINCT FROM pg_catalog.to_jsonb(hint.channel_id) OR r->'eventKey' IS DISTINCT FROM pg_catalog.to_jsonb(hint.event_key::text)
  OR r->'tags' IS DISTINCT FROM pg_catalog.to_jsonb('pending'::text) OR r->'clientProjection' IS DISTINCT FROM pg_catalog.to_jsonb('independent'::text)
  OR (r->'welcome' IS DISTINCT FROM pg_catalog.to_jsonb('pending'::text) AND r->'welcome' IS DISTINCT FROM pg_catalog.to_jsonb('expired'::text)) THEN RAISE EXCEPTION 'selection receipt mismatch' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT h FROM public.wcb_channel_hold_candidate_v1 WHERE hold_id=p_hold_id FOR UPDATE;
 IF ROW(h.hold_id,h.event_id,h.event_key,h.corp_id,h.channel_id,h.state_token,h.external_user_id,h.member_user_id)
  IS DISTINCT FROM ROW(hint.hold_id,hint.event_id,hint.event_key,hint.corp_id,hint.channel_id,hint.state_token,hint.external_user_id,hint.member_user_id) THEN RAISE EXCEPTION 'selection hold mismatch' USING ERRCODE='23514'; END IF;
 IF env->>'kind'='held' THEN
  IF EXISTS(SELECT 1 FROM pg_catalog.unnest(ARRAY['operationId','authorRevision','appliedRevision','authorHash','desiredHash','resultHash','outcomeHash','ownedConfigId','attemptNo']) x(k) WHERE r->x.k IS DISTINCT FROM 'null'::jsonb) THEN RAISE EXCEPTION 'selection receipt mismatch' USING ERRCODE='23514'; END IF;
  RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','source_held','authorization','HOLD','requiresTrustedTransactionVerification',true);
 END IF;
 IF env->'authorization' IS DISTINCT FROM pg_catalog.to_jsonb('HOLD'::text) OR pg_catalog.jsonb_typeof(env->'source') IS DISTINCT FROM 'object' OR NOT (env->'source' ?& ARRAY['authorText','desiredText','wireText','resultText','outcomeText']) OR (SELECT count(*) FROM pg_catalog.jsonb_object_keys(env->'source'))<>5 OR pg_catalog.jsonb_typeof(env->'source'->'authorText') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'selection source mismatch' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT pin FROM public.wcb_channel_hold_source_candidate_v1 WHERE hold_id=p_hold_id;
 IF ROW(pin.event_id,pin.corp_id,pin.channel_id) IS DISTINCT FROM ROW(h.event_id,h.corp_id,h.channel_id)
  OR r->'operationId' IS DISTINCT FROM pg_catalog.to_jsonb(pin.operation_id::text) OR r->'authorRevision' IS DISTINCT FROM pg_catalog.to_jsonb(pin.author_revision)
  OR r->'appliedRevision' IS DISTINCT FROM pg_catalog.to_jsonb(pin.applied_revision) OR r->'authorHash' IS DISTINCT FROM pg_catalog.to_jsonb(pin.author_hash::text)
  OR r->'desiredHash' IS DISTINCT FROM pg_catalog.to_jsonb(pin.desired_hash::text) OR r->'resultHash' IS DISTINCT FROM pg_catalog.to_jsonb(pin.result_hash::text)
  OR r->'outcomeHash' IS DISTINCT FROM pg_catalog.to_jsonb(pin.outcome_hash::text) OR r->'ownedConfigId' IS DISTINCT FROM pg_catalog.to_jsonb(pin.owned_config_id::text)
  OR r->'attemptNo' IS DISTINCT FROM pg_catalog.to_jsonb(pin.attempt_no) THEN RAISE EXCEPTION 'selection pin mismatch' USING ERRCODE='23514'; END IF;
 raw_author:=env->'source'->>'authorText';
 IF pg_catalog.octet_length(raw_author)>65536 OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(raw_author,'UTF8')),'hex') IS DISTINCT FROM pin.author_hash THEN RAISE EXCEPTION 'selection author mismatch' USING ERRCODE='23514'; END IF;
 IF (raw_author IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'selection author invalid' USING ERRCODE='23514'; END IF;
 author_value:=raw_author::jsonb;
 IF NOT (author_value ?& ARRAY['version','author']) OR (SELECT count(*) FROM pg_catalog.jsonb_object_keys(author_value))<>2 OR author_value->'version' IS DISTINCT FROM '1'::jsonb OR pg_catalog.jsonb_typeof(author_value->'author') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'selection author invalid' USING ERRCODE='23514'; END IF;
 IF author_value->'author'->'welcome_type' IS DISTINCT FROM '1'::jsonb THEN
  RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','not_inherited','authorization','HOLD','requiresTrustedTransactionVerification',true);
 END IF;
 -- No input row, tenant or member is supplied by the caller. Missing membership is HOLD.
 IF h.member_user_id='0' OR (SELECT count(*) FROM public.work_member m WHERE m.corp_id=h.corp_id AND m.userid COLLATE "C"=h.member_user_id COLLATE "C")<>1 THEN
  RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','member_unavailable','authorization','HOLD','requiresTrustedTransactionVerification',true);
 END IF;
 -- One statement captures the bounded global eligible inventory. It intentionally
 -- includes rows without a matching owner, rather than silently excluding them.
 WITH eligible AS MATERIALIZED (
  SELECT w.id,w.type,w.sort,w.create_time,
   CASE WHEN octet_length(COALESCE(w.content,''))+octet_length(COALESCE(w.attachments,''))<=65536 THEN w.content ELSE NULL END AS content,
   CASE WHEN octet_length(COALESCE(w.content,''))+octet_length(COALESCE(w.attachments,''))<=65536 THEN w.attachments ELSE NULL END AS attachments,
   (octet_length(COALESCE(w.content,''))+octet_length(COALESCE(w.attachments,''))>65536) AS oversize,
   EXISTS(SELECT 1 FROM public.work_welcome_relation z WHERE z.welcome_id=w.id AND lower(z.userid COLLATE "C")=lower(h.member_user_id COLLATE "C")) AS member_match,
   EXISTS(SELECT 1 FROM public.work_welcome_relation z WHERE z.welcome_id=w.id AND lower(z.userid COLLATE "C")=lower(h.member_user_id COLLATE "C") AND z.userid COLLATE "C"<>h.member_user_id COLLATE "C") AS case_variant,
   own.corp_id AS owner_corp,own.revision AS owner_revision,own.pin_digest AS owner_digest,
   public.wcb_welcome_digest_v0190(w.id) AS actual_digest
  FROM public.work_welcome w LEFT JOIN public.work_callback_welcome_owner own ON own.welcome_id=w.id
  WHERE w.delete_time IS NULL AND (w.type=0 OR EXISTS(SELECT 1 FROM public.work_welcome_relation z WHERE z.welcome_id=w.id AND lower(z.userid COLLATE "C")=lower(h.member_user_id COLLATE "C"))) LIMIT 257
 )
 SELECT count(*),COALESCE(jsonb_agg(jsonb_build_object('id',id,'type',type,'sort',sort,'createTime',create_time,'content',content,'attachmentsText',attachments,'oversize',oversize,'memberMatch',member_match,'caseVariant',case_variant,'ownerCorp',owner_corp,'ownerRevision',owner_revision,'ownerDigest',owner_digest,'actualDigest',actual_digest) ORDER BY id),'[]'::jsonb)
 INTO candidate_count,inventory FROM eligible;
 IF candidate_count>256 THEN RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','inventory_limit','authorization','HOLD','requiresTrustedTransactionVerification',true); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(inventory) a(v) WHERE a.v->'oversize'='true'::jsonb) THEN RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','inventory_limit','authorization','HOLD','requiresTrustedTransactionVerification',true); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(inventory) a(v) WHERE a.v->'caseVariant'='true'::jsonb OR a.v->>'ownerCorp' IS DISTINCT FROM h.corp_id OR a.v->>'ownerDigest' IS NULL OR a.v->>'actualDigest' IS DISTINCT FROM a.v->>'ownerDigest' OR (a.v->>'ownerRevision')::integer<1) THEN
  RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','candidate_unproven','authorization','HOLD','requiresTrustedTransactionVerification',true);
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(inventory) a(v) WHERE a.v->'memberMatch'='true'::jsonb) THEN branch:='member';
 ELSIF candidate_count>0 THEN branch:='default'; ELSE branch:='none'; END IF;
 IF branch<>'none' THEN
  SELECT a.v INTO winner FROM jsonb_array_elements(inventory) a(v)
   WHERE branch='default' OR a.v->'memberMatch'='true'::jsonb
   ORDER BY (a.v->>'sort')::integer DESC,(a.v->>'createTime')::integer DESC LIMIT 1;
  SELECT count(*) INTO top_count FROM jsonb_array_elements(inventory) a(v)
   WHERE (branch='default' OR a.v->'memberMatch'='true'::jsonb) AND a.v->'sort'=winner->'sort' AND a.v->'createTime'=winner->'createTime';
  IF top_count<>1 THEN RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','rank_tie','authorization','HOLD','requiresTrustedTransactionVerification',true); END IF;
  IF pg_catalog.octet_length(COALESCE(winner->>'content',''))+pg_catalog.octet_length(COALESCE(winner->>'attachmentsText',''))>65536 THEN RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','selected_size','authorization','HOLD','requiresTrustedTransactionVerification',true); END IF;
 END IF;
 snapshot_text:=pg_catalog.jsonb_build_object('version',1,'origin','inherited','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'memberUserId',h.member_user_id,'authorHash',pin.author_hash,'branch',branch,'inventory',inventory,'selected',winner)::text;
 IF pg_catalog.octet_length(snapshot_text)>262144 THEN RETURN pg_catalog.jsonb_build_object('version',1,'kind','unavailable','holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'reason','inventory_limit','authorization','HOLD','requiresTrustedTransactionVerification',true); END IF;
 snapshot_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(snapshot_text,'UTF8')),'hex');
 RETURN pg_catalog.jsonb_build_object('version',1,'kind','observed','origin','inherited','sourceSnapshotHash',snapshot_hash,'snapshotText',snapshot_text,'holdId',p_hold_id::text,'corpId',h.corp_id,'eventId',h.event_id,'authorHash',pin.author_hash,'memberUserId',h.member_user_id,'branch',branch,'inventory',(SELECT COALESCE(jsonb_agg((z.v - 'content' - 'attachmentsText' - 'oversize') ORDER BY (z.v->>'id')::integer),'[]'::jsonb) FROM jsonb_array_elements(inventory) z(v)),'selected',(winner - 'oversize'),'authorization','HOLD','requiresTrustedTransactionVerification',true);
END $material$;
REVOKE ALL ON FUNCTION public.wcb_channel_inherited_selection_candidate_v1(uuid) FROM PUBLIC;
ALTER FUNCTION public.wcb_channel_inherited_selection_candidate_v1(uuid) OWNER TO "${owner}";
`;
}
