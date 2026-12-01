import {old188Acl,old188Runtime,old190Runtime,oldInline190} from './oldPolicyBodies';
/** Exact Source122 0195 source templates only; catalog/OIDs and actual permissions
 * require separately proven before/after and native commissioning. */
export const welcomeFunctionNames=Object.freeze(['wcb_welcome_profile_v220','wcb_welcome_owner_cap_v220','wcb_welcome_rows_guard_v220','wcb_welcome_immutable_v220','wcb_welcome_php_truthy_v220','wcb_welcome_gates_v220','wcb_welcome_read_v220','wcb_welcome_write_v220','wcb_welcome_close_v220','wcb_welcome_list_v224','wcb_welcome_wire_close_v225','wcb_welcome_write_v225','wcb_welcome_outcome_v225','wcb_welcome_reservation_guard_v227','wcb_welcome_reservation_close_v227','wcb_welcome_reserve_v227','wcb_welcome_discover_v227','wcb_welcome_settle_v227','wcb_welcome_write_v227','wcb_action_read_bridge_v229','wcb_action_list_v229','wcb_action_context_v229','wcb_action_version_capture_v230','wcb_action_catalog_v231','wcb_action_decision_receipt_immutable_v231','wcb_action_reference_v231','wcb_action_decision_gates_v231','wcb_action_reservation_guard_v231','wcb_action_reserve_v231','wcb_action_discover_v231','wcb_action_settle_v231','wcb_action_reservation_check_v231','wcb_action_reservation_close_v231','wcb_action_outcome_v231','wcb_action_decision_statement_ok_v231','wcb_action_decision_row_ok_v231','wcb_action_decision_receipt_guard_v231','wcb_action_decision_marker_close_v231','wcb_action_decide_private_v231','wcb_action_decide_v231','wcb_action_history_v233'] as const);
export type WelcomeFunctionName=typeof welcomeFunctionNames[number];
export interface WelcomePolicyBinding {database:string;databaseOid:number;login:string;loginOid:number;owner:string;ownerOid:number;expectedBodies?:Readonly<Record<WelcomeFunctionName,string>>}
function exactBodies(input:WelcomePolicyBinding['expectedBodies']):Record<WelcomeFunctionName,string> {
 if(input===null||typeof input!=='object'||(Object.getPrototypeOf(input)!==Object.prototype&&Object.getPrototypeOf(input)!==null)||Object.getOwnPropertySymbols(input).length)throw Error('policy_bodies_invalid');
 const descriptors=Object.getOwnPropertyDescriptors(input),keys=Object.keys(descriptors);
 if(keys.length!==welcomeFunctionNames.length||keys.some(k=>!welcomeFunctionNames.includes(k as WelcomeFunctionName)))throw Error('policy_bodies_invalid');
 const out=Object.create(null) as Record<WelcomeFunctionName,string>;
 for(const k of welcomeFunctionNames){const d=descriptors[k];if(!d||!('value' in d)||typeof d.value!=='string'||d.value.length===0||(d.value.includes('\0')||d.value.includes('__WCR_WELCOME_SHAPE_')))throw Error('policy_bodies_invalid');out[k]=d.value;}
 return out;
}
const literal=(s:string)=>"E'"+s.replace(/\\/g,"\\\\").replace(/'/g,"''")+"'";
export type WelcomePolicyDefinition='wcs_acl_ok_v0188'|'wcs_runtime_ok_v0188'|'wcb_client_runtime_ok_v0190';
const ident=(v:string)=>{if(typeof v!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(v))throw Error('policy_binding_invalid');return v;};
const oid=(v:number)=>{if(!Number.isSafeInteger(v)||v<1||v>4294967295)throw Error('policy_binding_invalid');return v;};
function check(b:WelcomePolicyBinding):void {
 ident(b.database);oid(b.databaseOid);ident(b.login);oid(b.loginOid);ident(b.owner);oid(b.ownerOid);
 if(b.login===b.owner||b.loginOid===b.ownerOid||b.ownerOid!==4294967294||b.databaseOid===4294967294||b.loginOid===4294967294||b.owner.startsWith(`wcs188_${b.databaseOid}_`)||b.owner.startsWith(`wcb189_${b.databaseOid}_`))throw Error('policy_binding_invalid');
}
const once=(s:string,before:string,after:string):string=>{
 const i=s.indexOf(before);if(i<0||s.indexOf(before,i+before.length)>=0)throw Error('policy_anchor_mismatch');return s.slice(0,i)+after+s.slice(i+before.length);
};
const triggerAdditions:ReadonlyArray<readonly unknown[]>=[
 ['work_welcome','welcome_rows_v220',31,'O',0,'','',false,false,false,null,'wcb_welcome_rows_guard_v220','public'],
 ['work_welcome','welcome_truncate_v220',34,'O',0,'','',false,false,false,null,'wcb_welcome_rows_guard_v220','public'],
 ['work_welcome_relation','welcome_relation_rows_v220',31,'O',0,'','',false,false,false,null,'wcb_welcome_rows_guard_v220','public'],
 ['work_welcome_relation','welcome_relation_truncate_v220',34,'O',0,'','',false,false,false,null,'wcb_welcome_rows_guard_v220','public'],
];
export const welcomePolicyTriggers=Object.freeze(triggerAdditions.map(t=>Object.freeze([...t])));
const tableEntries=[
 ['work_welcome','SELECT'],['work_welcome','INSERT'],['work_welcome','UPDATE'],['work_welcome','DELETE'],
 ['work_welcome_relation','SELECT'],['work_welcome_relation','INSERT'],['work_welcome_relation','DELETE'],
 ['work_callback_welcome_owner','SELECT'],['work_callback_welcome_owner','INSERT'],['work_callback_welcome_owner','UPDATE'],['work_callback_welcome_owner','DELETE'],
] as const;
function policyProfile(b:WelcomePolicyBinding):string {
 const bodies=exactBodies(b.expectedBodies);
 const profile=`
 IF db<>${b.databaseOid}::oid OR current_database()<>'${b.database}' OR owner_oid=${b.ownerOid}::oid OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles r WHERE r.oid=${b.ownerOid}::oid AND r.rolname='${b.owner}' AND NOT(r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR r.rolinherit) AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid)) OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles r WHERE r.oid=${b.loginOid}::oid AND r.rolname='${b.login}' AND r.rolcanlogin AND NOT(r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR r.rolinherit) AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid)) THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM (VALUES ('wcb_welcome_tx_cap_v220'),('wcb_welcome_receipt_v220'),('wcb_welcome_tombstone_v220'),('wcb_welcome_wire_v225'),('wcb_welcome_reservation_v227'),('wcb_action_version_v230'),('wcb_action_decision_receipt_v231'),('wcb_action_reservation_v231'),('wcb_action_decision_marker_v231')) z(name) WHERE to_regclass('public.'||z.name) IS NULL) THEN RETURN false;END IF;
 IF (__WCR_WELCOME_SHAPE_QUERY__) IS DISTINCT FROM __WCR_WELCOME_SHAPE_JSON__::jsonb THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM (VALUES ('work_welcome'),('work_welcome_relation'),('work_callback_welcome_owner'),('wcb_welcome_tx_cap_v220'),('wcb_welcome_receipt_v220'),('wcb_welcome_tombstone_v220'),('wcb_welcome_wire_v225'),('wcb_welcome_reservation_v227'),('wcb_action_version_v230'),('wcb_action_decision_receipt_v231'),('wcb_action_reservation_v231'),('wcb_action_decision_marker_v231')) z(relname) CROSS JOIN unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER']) p(privilege) WHERE pg_catalog.has_table_privilege(${b.loginOid}::oid,to_regclass('public.'||z.relname),p.privilege) OR pg_catalog.has_any_column_privilege(${b.loginOid}::oid,to_regclass('public.'||z.relname),CASE WHEN p.privilege IN ('INSERT','UPDATE') THEN p.privilege ELSE 'UPDATE' END)) THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM (VALUES ('wcb_welcome_tx_cap_v220'),('wcb_welcome_receipt_v220'),('wcb_welcome_tombstone_v220'),('wcb_welcome_wire_v225'),('wcb_welcome_reservation_v227'),('wcb_action_version_v230'),('wcb_action_decision_receipt_v231'),('wcb_action_reservation_v231'),('wcb_action_decision_marker_v231')) z(name) WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=z.name AND c.relowner=${b.ownerOid}::oid AND c.relkind='r' AND c.relpersistence='p' AND NOT c.relispartition AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity AND c.reloptions IS NULL AND c.reloftype=0 AND c.relreplident='d' AND c.relam=(SELECT oid FROM pg_catalog.pg_am WHERE amname='heap') AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_inherits h WHERE h.inhrelid=c.oid OR h.inhparent=c.oid) AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_rewrite rw WHERE rw.ev_class=c.oid) AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND (SELECT COALESCE(jsonb_agg(jsonb_build_array(aa.grantee,aa.privilege_type,aa.is_grantable,aa.grantor) ORDER BY aa.grantee,aa.privilege_type),'[]'::jsonb) FROM pg_catalog.aclexplode(a.attacl) aa) IS DISTINCT FROM CASE WHEN z.name='wcb_action_reservation_v231' AND a.attname IN ('state','committed_txid') THEN jsonb_build_array(jsonb_build_array((SELECT oid FROM pg_catalog.pg_roles WHERE rolname='wcb189_${b.databaseOid}_process'),'UPDATE',false,${b.ownerOid}::oid)) ELSE '[]'::jsonb END) AND (SELECT jsonb_agg(jsonb_build_array(q.grantee,q.privilege_type,q.is_grantable,q.grantor) ORDER BY q.grantee,q.privilege_type) FROM pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) q) IS NOT DISTINCT FROM (SELECT jsonb_agg(jsonb_build_array(p.grantee,p.privilege,false,${b.ownerOid}::oid) ORDER BY p.grantee,p.privilege) FROM (SELECT ${b.ownerOid}::oid AS grantee,unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS privilege UNION ALL SELECT (SELECT oid FROM pg_catalog.pg_roles WHERE rolname='wcb189_${b.databaseOid}_process'),ap.privilege FROM (VALUES ('wcb_action_version_v230','SELECT'),('wcb_action_decision_receipt_v231','SELECT'),('wcb_action_decision_receipt_v231','INSERT'),('wcb_action_decision_marker_v231','SELECT'),('wcb_action_decision_marker_v231','INSERT'),('wcb_action_decision_marker_v231','DELETE'),('wcb_action_reservation_v231','SELECT')) ap(name,privilege) WHERE z.name=ap.name) p))) THEN RETURN false;END IF;
 IF (SELECT COALESCE(jsonb_agg(jsonb_build_array(c.relname,t.tgname,t.tgtype,t.tgenabled,t.tgnargs,encode(t.tgargs,'hex'),t.tgattr::text,(t.tgconstraint<>0),t.tgdeferrable,t.tginitdeferred,pg_catalog.pg_get_expr(t.tgqual,t.tgrelid),p.proname,n.nspname) ORDER BY c.relname COLLATE "C",t.tgname COLLATE "C"),'[]'::jsonb) FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace cn ON cn.oid=c.relnamespace JOIN pg_catalog.pg_proc p ON p.oid=t.tgfoid JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE cn.nspname='public' AND c.relname IN('wcb_welcome_tx_cap_v220','wcb_welcome_receipt_v220','wcb_welcome_tombstone_v220','wcb_welcome_wire_v225','wcb_welcome_reservation_v227','wcb_action_version_v230','wcb_action_decision_receipt_v231','wcb_action_reservation_v231','wcb_action_decision_marker_v231') AND NOT t.tgisinternal) IS DISTINCT FROM '[["wcb_action_decision_marker_v231","wcad231marker_close",5,"O",0,"","",true,true,true,null,"wcb_action_decision_marker_close_v231","public"],["wcb_action_decision_receipt_v231","wcad231receipt_immutable",58,"O",0,"","",false,false,false,null,"wcb_action_decision_receipt_immutable_v231","public"],["wcb_action_decision_receipt_v231","wcad231receipt_insert",7,"O",0,"","",false,false,false,null,"wcb_action_decision_receipt_guard_v231","public"],["wcb_action_decision_receipt_v231","wcb_action_reservation_receipt_close_v231",5,"O",0,"","",true,true,true,null,"wcb_action_reservation_close_v231","public"],["wcb_action_reservation_v231","wcb_action_reservation_close_v231",21,"O",0,"","",true,true,true,null,"wcb_action_reservation_close_v231","public"],["wcb_action_reservation_v231","wcb_action_reservation_guard_v231",31,"O",0,"","",false,false,false,null,"wcb_action_reservation_guard_v231","public"],["wcb_action_reservation_v231","wcb_action_reservation_truncate_v231",34,"O",0,"","",false,false,false,null,"wcb_action_reservation_guard_v231","public"],["wcb_welcome_receipt_v220","welcome_receipt_close_v220",5,"O",0,"","",true,true,true,null,"wcb_welcome_close_v220","public"],["wcb_welcome_receipt_v220","welcome_receipt_immutable_v220",58,"O",0,"","",false,false,false,null,"wcb_welcome_immutable_v220","public"],["wcb_welcome_receipt_v220","welcome_reservation_receipt_close_v227",5,"O",0,"","",true,true,true,null,"wcb_welcome_reservation_close_v227","public"],["wcb_welcome_receipt_v220","welcome_wire_receipt_close_v225",5,"O",0,"","",true,true,true,null,"wcb_welcome_wire_close_v225","public"],["wcb_welcome_reservation_v227","welcome_reservation_close_v227",21,"O",0,"","",true,true,true,null,"wcb_welcome_reservation_close_v227","public"],["wcb_welcome_reservation_v227","welcome_reservation_guard_v227",31,"O",0,"","",false,false,false,null,"wcb_welcome_reservation_guard_v227","public"],["wcb_welcome_reservation_v227","welcome_reservation_truncate_v227",34,"O",0,"","",false,false,false,null,"wcb_welcome_reservation_guard_v227","public"],["wcb_welcome_tombstone_v220","welcome_tombstone_close_v220",5,"O",0,"","",true,true,true,null,"wcb_welcome_close_v220","public"],["wcb_welcome_tombstone_v220","welcome_tombstone_immutable_v220",58,"O",0,"","",false,false,false,null,"wcb_welcome_immutable_v220","public"],["wcb_welcome_wire_v225","welcome_reservation_wire_close_v227",5,"O",0,"","",true,true,true,null,"wcb_welcome_reservation_close_v227","public"],["wcb_welcome_wire_v225","welcome_wire_close_v225",5,"O",0,"","",true,true,true,null,"wcb_welcome_wire_close_v225","public"],["wcb_welcome_wire_v225","welcome_wire_immutable_v225",58,"O",0,"","",false,false,false,null,"wcb_welcome_immutable_v220","public"]]'::jsonb THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM (VALUES
  ('wcb_welcome_profile_v220()','plpgsql','v',true,'void',false,NULL::text[],${literal(bodies.wcb_welcome_profile_v220)}),
  ('wcb_welcome_owner_cap_v220(text,public.work_callback_welcome_owner,public.work_callback_welcome_owner)','plpgsql','v',false,'boolean',false,ARRAY['p_op','p_old','p_new']::text[],${literal(bodies.wcb_welcome_owner_cap_v220)}),
  ('wcb_welcome_rows_guard_v220()','plpgsql','v',false,'trigger',false,NULL::text[],${literal(bodies.wcb_welcome_rows_guard_v220)}),
  ('wcb_welcome_immutable_v220()','plpgsql','v',false,'trigger',false,NULL::text[],${literal(bodies.wcb_welcome_immutable_v220)}),
  ('wcb_welcome_php_truthy_v220(jsonb)','sql','i',false,'boolean',false,ARRAY['v']::text[],${literal(bodies.wcb_welcome_php_truthy_v220)}),
  ('wcb_welcome_gates_v220(text)','plpgsql','v',false,'void',false,ARRAY['p_corp']::text[],${literal(bodies.wcb_welcome_gates_v220)}),
  ('wcb_welcome_read_v220(integer,text)','plpgsql','v',true,'jsonb',true,ARRAY['p_welcome','p_corp']::text[],${literal(bodies.wcb_welcome_read_v220)}),
  ('wcb_welcome_write_v220(text)','plpgsql','v',true,'jsonb',false,ARRAY['p_command_text']::text[],${literal(bodies.wcb_welcome_write_v220)}),
  ('wcb_welcome_close_v220()','plpgsql','v',true,'trigger',false,NULL::text[],${literal(bodies.wcb_welcome_close_v220)}),
  ('wcb_welcome_list_v224(text,integer,integer,jsonb,text)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_page','p_limit','p_users','p_add_time']::text[],${literal(bodies.wcb_welcome_list_v224)}),
  ('wcb_welcome_wire_close_v225()','plpgsql','v',true,'trigger',false,NULL::text[],${literal(bodies.wcb_welcome_wire_close_v225)}),
  ('wcb_welcome_write_v225(text,text,text)','plpgsql','v',true,'jsonb',false,ARRAY['p_command_text','p_wire_text','p_actor_credential']::text[],${literal(bodies.wcb_welcome_write_v225)}),
  ('wcb_welcome_outcome_v225(text,text,integer,text,text)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_request_id','p_actor_id','p_fingerprint','p_actor_credential']::text[],${literal(bodies.wcb_welcome_outcome_v225)}),
  ('wcb_welcome_reservation_guard_v227()','plpgsql','v',true,'trigger',false,NULL::text[],${literal(bodies.wcb_welcome_reservation_guard_v227)}),
  ('wcb_welcome_reservation_close_v227()','plpgsql','v',true,'trigger',false,NULL::text[],${literal(bodies.wcb_welcome_reservation_close_v227)}),
  ('wcb_welcome_reserve_v227(text,integer,text,text)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_actor','p_credential','p_reference']::text[],${literal(bodies.wcb_welcome_reserve_v227)}),
  ('wcb_welcome_discover_v227(text,integer)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_actor']::text[],${literal(bodies.wcb_welcome_discover_v227)}),
  ('wcb_welcome_settle_v227(text,integer,text,text,text)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_actor','p_credential','p_reference','p_action']::text[],${literal(bodies.wcb_welcome_settle_v227)}),
  ('wcb_welcome_write_v227(text,text,text)','plpgsql','v',true,'jsonb',true,ARRAY['p_command_text','p_wire_text','p_credential']::text[],${literal(bodies.wcb_welcome_write_v227)}),
  ('wcb_action_read_bridge_v229(text,text,jsonb)','plpgsql','v',true,'jsonb',false,ARRAY['p_corp','p_purpose','p_query']::text[],${literal(bodies.wcb_action_read_bridge_v229)}),
  ('wcb_action_list_v229(text,jsonb)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_query']::text[],${literal(bodies.wcb_action_list_v229)}),
  ('wcb_action_context_v229(text,integer)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_action']::text[],${literal(bodies.wcb_action_context_v229)}),
  ('wcb_action_version_capture_v230()','plpgsql','v',true,'trigger',false,NULL::text[],${literal(bodies.wcb_action_version_capture_v230)}),
  ('wcb_action_catalog_v231()','plpgsql','v',true,'void',false,NULL::text[],${literal(bodies.wcb_action_catalog_v231)}),
  ('wcb_action_decision_receipt_immutable_v231()','plpgsql','v',true,'trigger',false,NULL::text[],${literal(bodies.wcb_action_decision_receipt_immutable_v231)}),
  ('wcb_action_reference_v231(text)','plpgsql','i',false,'jsonb',false,ARRAY['p_text']::text[],${literal(bodies.wcb_action_reference_v231)}),
  ('wcb_action_decision_gates_v231(text)','plpgsql','v',false,'void',false,ARRAY['p_corp']::text[],${literal(bodies.wcb_action_decision_gates_v231)}),
  ('wcb_action_reservation_guard_v231()','plpgsql','v',true,'trigger',false,NULL::text[],${literal(bodies.wcb_action_reservation_guard_v231)}),
  ('wcb_action_reserve_v231(text,integer,text,text)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_actor','p_credential','p_reference']::text[],${literal(bodies.wcb_action_reserve_v231)}),
  ('wcb_action_discover_v231(text,integer)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_actor']::text[],${literal(bodies.wcb_action_discover_v231)}),
  ('wcb_action_settle_v231(text,integer,text,text,text)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_actor','p_credential','p_reference','p_action']::text[],${literal(bodies.wcb_action_settle_v231)}),
  ('wcb_action_reservation_check_v231(uuid)','plpgsql','v',false,'void',false,ARRAY['p_key']::text[],${literal(bodies.wcb_action_reservation_check_v231)}),
  ('wcb_action_reservation_close_v231()','plpgsql','v',true,'trigger',false,NULL::text[],${literal(bodies.wcb_action_reservation_close_v231)}),
  ('wcb_action_outcome_v231(text,integer,text,text,text)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_actor','p_credential','p_request_id','p_fingerprint']::text[],${literal(bodies.wcb_action_outcome_v231)}),
  ('wcb_action_decision_statement_ok_v231()','sql','v',false,'boolean',false,NULL::text[],${literal(bodies.wcb_action_decision_statement_ok_v231)}),
  ('wcb_action_decision_row_ok_v231(public.work_contact_action_outbox,public.work_contact_action_outbox)','sql','v',false,'boolean',false,ARRAY['p_old','p_new']::text[],${literal(bodies.wcb_action_decision_row_ok_v231)}),
  ('wcb_action_decision_receipt_guard_v231()','plpgsql','v',false,'trigger',false,NULL::text[],${literal(bodies.wcb_action_decision_receipt_guard_v231)}),
  ('wcb_action_decision_marker_close_v231()','plpgsql','v',true,'trigger',false,NULL::text[],${literal(bodies.wcb_action_decision_marker_close_v231)}),
  ('wcb_action_decide_private_v231(jsonb,text,text)','plpgsql','v',true,'jsonb',false,ARRAY['p_command','p_wire','p_credential']::text[],${literal(bodies.wcb_action_decide_private_v231)}),
  ('wcb_action_decide_v231(text,text,text)','plpgsql','v',true,'jsonb',true,ARRAY['p_command_text','p_wire_text','p_credential']::text[],${literal(bodies.wcb_action_decide_v231)}),
  ('wcb_action_history_v233(text,integer,text,jsonb)','plpgsql','v',true,'jsonb',true,ARRAY['p_corp','p_action','p_action_key','p_query']::text[],${literal(bodies.wcb_action_history_v233)})
 ) z(sig,lang,vol,definer,result,rpc,argnames,source_body) WHERE (SELECT count(*) FROM pg_catalog.pg_proc np JOIN pg_catalog.pg_namespace nn ON nn.oid=np.pronamespace WHERE nn.nspname='public' AND np.proname=split_part(z.sig,'(',1))<>1 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid=p.prolang WHERE p.oid=to_regprocedure('public.'||z.sig) AND p.proowner=(CASE WHEN z.sig IN ('wcb_action_read_bridge_v229(text,text,jsonb)','wcb_action_catalog_v231()','wcb_action_decide_private_v231(jsonb,text,text)','wcb_action_decision_statement_ok_v231()','wcb_action_decision_row_ok_v231(public.work_contact_action_outbox,public.work_contact_action_outbox)','wcb_action_decision_receipt_guard_v231()','wcb_action_decision_marker_close_v231()') THEN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname='wcb189_${b.databaseOid}_process') ELSE ${b.ownerOid}::oid END) AND l.lanname=z.lang AND p.provolatile=z.vol::"char" AND p.prosecdef=z.definer AND p.prorettype=to_regtype(z.result) AND p.proargnames IS NOT DISTINCT FROM z.argnames AND p.prosrc COLLATE "C" IS NOT DISTINCT FROM z.source_body COLLATE "C" AND p.proconfig=ARRAY['search_path=pg_catalog'] AND NOT p.proleakproof AND p.proparallel='u' AND NOT p.proisstrict AND NOT p.proretset AND p.prosupport=0 AND p.provariadic=0 AND p.pronargdefaults=0 AND p.proargdefaults IS NULL AND p.proargmodes IS NULL AND p.proallargtypes IS NULL AND p.procost=100 AND p.prorows=0 AND (SELECT array_agg(DISTINCT aa.grantee ORDER BY aa.grantee) FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) aa) IS NOT DISTINCT FROM (SELECT array_agg(v ORDER BY v) FROM unnest(CASE WHEN z.sig IN ('wcb_action_read_bridge_v229(text,text,jsonb)','wcb_action_catalog_v231()','wcb_action_decide_private_v231(jsonb,text,text)') THEN ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='wcb189_${b.databaseOid}_process'),${b.ownerOid}::oid] WHEN z.sig IN ('wcb_action_decision_statement_ok_v231()','wcb_action_decision_row_ok_v231(public.work_contact_action_outbox,public.work_contact_action_outbox)','wcb_action_decision_receipt_guard_v231()','wcb_action_decision_marker_close_v231()') THEN ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='wcb189_${b.databaseOid}_process')] WHEN z.sig IN ('wcb_action_reference_v231(text)','wcb_action_decision_gates_v231(text)') THEN ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='wcb189_${b.databaseOid}_process'),${b.ownerOid}::oid] WHEN z.rpc THEN ARRAY[${b.ownerOid}::oid,${b.loginOid}::oid] ELSE ARRAY[${b.ownerOid}::oid] END) v) AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) aa WHERE aa.grantor<>(CASE WHEN z.sig IN ('wcb_action_read_bridge_v229(text,text,jsonb)','wcb_action_catalog_v231()','wcb_action_decide_private_v231(jsonb,text,text)','wcb_action_decision_statement_ok_v231()','wcb_action_decision_row_ok_v231(public.work_contact_action_outbox,public.work_contact_action_outbox)','wcb_action_decision_receipt_guard_v231()','wcb_action_decision_marker_close_v231()') THEN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname='wcb189_${b.databaseOid}_process') ELSE ${b.ownerOid}::oid END) OR aa.privilege_type<>'EXECUTE' OR aa.is_grantable))) THEN RETURN false;END IF;`;
 return profile;
}
function extendTriggers(s:string):string {
 const marker="expected_triggers jsonb:='";const i=s.indexOf(marker);if(i<0||s.indexOf(marker,i+marker.length)>=0)throw Error('policy_anchor_mismatch');
 const start=i+marker.length,end=s.indexOf("'::jsonb;",start);if(end<0)throw Error('policy_anchor_mismatch');
 const original:unknown=JSON.parse(s.slice(start,end));if(!Array.isArray(original)||!original.every(x=>Array.isArray(x)))throw Error('policy_trigger_mismatch');
 const combined=[...original,...welcomePolicyTriggers.map(x=>[...x])];
 const keys=new Set<string>();for(const x of combined){const k=String(x[0])+'\u0000'+String(x[1]);if(keys.has(k))throw Error('policy_trigger_mismatch');keys.add(k);}
 combined.sort((a,b)=>{const ka=String(a[0])+'\u0000'+String(a[1]),kb=String(b[0])+'\u0000'+String(b[1]);return ka<kb?-1:ka>kb?1:0;});
 return s.slice(0,start)+JSON.stringify(combined)+s.slice(end);
}
/** Strict exact-template before. This changes policy source text only; it does
 * not fill SQL/jsonb expected models or runtime hashes. */
export function patchPolicyDefinition(name:WelcomePolicyDefinition,before:string,b:WelcomePolicyBinding):string {
 check(b);
 const expected=name==='wcs_acl_ok_v0188'?old188Acl:name==='wcs_runtime_ok_v0188'?old188Runtime:name==='wcb_client_runtime_ok_v0190'?old190Runtime:undefined;
 if(expected===undefined||before!==expected)throw Error('policy_before_mismatch');
 let s=before;
 if(name==='wcs_acl_ok_v0188'){
  const a="   UNION ALL SELECT r.oid,'SELECT' FROM pg_catalog.pg_roles r WHERE item.name='work_channel_statistics_scope' AND r.rolname IN('wcb189_'";
  const ins=`   UNION ALL SELECT ${b.ownerOid}::oid,'SELECT' WHERE item.name='work_channel_statistics_scope'\n`;
  s=once(s,a,ins+a);
  const c="WHERE a.attrelid=to_regclass('public.'||item.name) AND a.attnum>0 AND aa.grantee<>owner_oid";
  const exception=` AND NOT (item.name='work_channel_statistics_scope' AND a.attname='corp_id' AND aa.grantee=${b.ownerOid}::oid AND aa.privilege_type='UPDATE' AND NOT aa.is_grantable AND aa.grantor=owner_oid)`;
  s=once(s,c,c+exception);
  const end=" END LOOP;\n RETURN true;\nEND";
  const exists=` END LOOP;\n IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_attribute a CROSS JOIN LATERAL pg_catalog.aclexplode(a.attacl) aa WHERE a.attrelid='public.work_channel_statistics_scope'::regclass AND a.attname='corp_id' AND a.attnum>0 AND aa.grantee=${b.ownerOid}::oid AND aa.privilege_type='UPDATE' AND NOT aa.is_grantable AND aa.grantor=owner_oid) THEN RETURN false; END IF;\n RETURN true;\nEND`;
  return once(s,end,exists);
 }
 if(name==='wcs_runtime_ok_v0188'){
  const c='WHERE a.attrelid=x.oid AND a.attnum>0 AND aa.grantee<>owner_oid';
  const exception=` AND NOT (x.relname='work_channel_statistics_scope' AND a.attname='corp_id' AND aa.grantee=${b.ownerOid}::oid AND aa.privilege_type='UPDATE' AND NOT aa.is_grantable AND aa.grantor=owner_oid)`;
  return once(s,c,c+exception);
 }
 const profileAnchor=" SELECT relowner INTO owner_oid FROM pg_catalog.pg_class WHERE oid='public.work_channel_statistics_scope'::regclass;";
 const profile=policyProfile(b);
 s=once(s,profileAnchor,profileAnchor+profile);
 const digest="  IF x.name='wcb_welcome_digest_v0190' THEN allowed:=allowed||ARRAY(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=prefix||'process');END IF;";
 s=once(s,digest,digest.replace(';END IF;',`||ARRAY[${b.ownerOid}::oid];END IF;`));
 const tableAnchor='WHERE v.table_name=x.relname) q;';
 const values=tableEntries.map(([table,priv])=>`('${table}','${priv}')`).join(',');
 s=once(s,tableAnchor,`WHERE v.table_name=x.relname UNION ALL SELECT ${b.ownerOid}::oid,w.privilege FROM (VALUES ${values}) w(table_name,privilege) WHERE w.table_name=x.relname) q;`);
 const seq="(SELECT jsonb_agg(jsonb_build_array(owner_oid,q.privilege,false,owner_oid) ORDER BY q.privilege) FROM unnest(ARRAY['SELECT','UPDATE','USAGE']) q(privilege))";
 const seqAfter=`(SELECT jsonb_agg(jsonb_build_array(q.grantee,q.privilege,false,owner_oid) ORDER BY q.grantee,q.privilege) FROM (SELECT owner_oid AS grantee,unnest(ARRAY['SELECT','UPDATE','USAGE']) AS privilege UNION ALL SELECT ${b.ownerOid}::oid,'USAGE' WHERE x.oid='public.work_welcome_id_seq'::regclass) q)`;
 s=once(s,seq,seqAfter);
 return extendTriggers(s);
}

/** Patch the independently pinned Source122 inlined 190 template. This has
 * different CTE anchors from the raw definition and must never be replaced by it. */
export function patchInline190Policy(before:string,b:WelcomePolicyBinding):string {
 check(b);if(before!==oldInline190)throw Error('policy_before_mismatch');let s=before;
 const profileAnchor=" SELECT relowner INTO owner_oid FROM pg_catalog.pg_class WHERE oid='public.work_channel_statistics_scope'::regclass;";
 s=once(s,profileAnchor,profileAnchor+policyProfile(b));
 const digest="(CASE WHEN metadata_row86.name='wcb_welcome_digest_v0190' THEN ARRAY(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=prefix||'process') ELSE ARRAY[]::oid[] END)";
 s=once(s,digest,digest.replace(" ELSE ARRAY[]::oid[] END)",`||ARRAY[${b.ownerOid}::oid] ELSE ARRAY[]::oid[] END)`));
 const tableAnchor='WHERE v.table_name=table_row108.relname) q) END)';
 const values=tableEntries.map(([table,priv])=>`('${table}','${priv}')`).join(',');
 s=once(s,tableAnchor,`WHERE v.table_name=table_row108.relname UNION ALL SELECT ${b.ownerOid}::oid,w.privilege FROM (VALUES ${values}) w(table_name,privilege) WHERE w.table_name=table_row108.relname) q) END)`);
 const seq="(SELECT jsonb_agg(jsonb_build_array(owner_oid,q.privilege,false,owner_oid) ORDER BY q.privilege) FROM unnest(ARRAY['SELECT','UPDATE','USAGE']) q(privilege))";
 const seqAfter=`(SELECT jsonb_agg(jsonb_build_array(q.grantee,q.privilege,false,owner_oid) ORDER BY q.grantee,q.privilege) FROM (SELECT owner_oid AS grantee,unnest(ARRAY['SELECT','UPDATE','USAGE']) AS privilege UNION ALL SELECT ${b.ownerOid}::oid,'USAGE' WHERE x.oid='public.work_welcome_id_seq'::regclass) q)`;
 s=once(s,seq,seqAfter);return extendTriggers(s);
}

/** SQL fragments only. Before executing a transition, the installer must
 * prove every added privilege absent and all original objects exact. Reversal
 * is valid only against the verified exact after-state from that transition. */
export function renderPolicyGrants(b:WelcomePolicyBinding) {
 check(b);const q=(x:string)=>`"${x}"`;
 const additions=[
  `GRANT EXECUTE ON FUNCTION public.wcb_action_reserve_v231(text,integer,text,text) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_action_discover_v231(text,integer) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_action_settle_v231(text,integer,text,text,text) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_action_outcome_v231(text,integer,text,text,text) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_action_decide_v231(text,text,text) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_action_history_v233(text,integer,text,jsonb) TO ${q(b.login)}`,
  `GRANT SELECT (userid,name,corp_id) ON public.work_member TO ${q(b.owner)}`,
  `GRANT SELECT ON public.work_channel_statistics_scope TO ${q(b.owner)}`,
  `GRANT UPDATE (corp_id) ON public.work_channel_statistics_scope TO ${q(b.owner)}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON public.work_welcome TO ${q(b.owner)}`,
  `GRANT SELECT, INSERT, DELETE ON public.work_welcome_relation TO ${q(b.owner)}`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON public.work_callback_welcome_owner TO ${q(b.owner)}`,
  `GRANT USAGE ON SEQUENCE public.work_welcome_id_seq TO ${q(b.owner)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_welcome_digest_v0190(integer) TO ${q(b.owner)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_welcome_read_v220(integer,text) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_welcome_reserve_v227(text,integer,text,text) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_welcome_discover_v227(text,integer) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_welcome_settle_v227(text,integer,text,text,text) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_welcome_write_v227(text,text,text) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_welcome_outcome_v225(text,text,integer,text,text) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_welcome_list_v224(text,integer,integer,jsonb,text) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_action_list_v229(text,jsonb) TO ${q(b.login)}`,
  `GRANT EXECUTE ON FUNCTION public.wcb_action_context_v229(text,integer) TO ${q(b.login)}`,
 ];
 const reverse=[
  `REVOKE EXECUTE ON FUNCTION public.wcb_action_history_v233(text,integer,text,jsonb) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_action_decide_v231(text,text,text) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_action_outcome_v231(text,integer,text,text,text) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_action_settle_v231(text,integer,text,text,text) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_action_discover_v231(text,integer) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_action_reserve_v231(text,integer,text,text) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_action_context_v229(text,integer) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_action_list_v229(text,jsonb) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_welcome_settle_v227(text,integer,text,text,text) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_welcome_discover_v227(text,integer) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_welcome_reserve_v227(text,integer,text,text) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_welcome_list_v224(text,integer,integer,jsonb,text) FROM ${q(b.login)}`,
  `REVOKE SELECT (userid,name,corp_id) ON public.work_member FROM ${q(b.owner)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_welcome_outcome_v225(text,text,integer,text,text) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_welcome_write_v227(text,text,text) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_welcome_read_v220(integer,text) FROM ${q(b.login)}`,
  `REVOKE EXECUTE ON FUNCTION public.wcb_welcome_digest_v0190(integer) FROM ${q(b.owner)}`,
  `REVOKE USAGE ON SEQUENCE public.work_welcome_id_seq FROM ${q(b.owner)}`,
  `REVOKE SELECT, INSERT, UPDATE, DELETE ON public.work_callback_welcome_owner FROM ${q(b.owner)}`,
  `REVOKE SELECT, INSERT, DELETE ON public.work_welcome_relation FROM ${q(b.owner)}`,
  `REVOKE SELECT, INSERT, UPDATE, DELETE ON public.work_welcome FROM ${q(b.owner)}`,
  `REVOKE UPDATE (corp_id) ON public.work_channel_statistics_scope FROM ${q(b.owner)}`,
  `REVOKE SELECT ON public.work_channel_statistics_scope FROM ${q(b.owner)}`,
 ];
 return Object.freeze({
  roleCreate:`CREATE ROLE ${q(b.owner)} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`,
  forwardGrants:Object.freeze(additions),reverseGrants:Object.freeze(reverse),
  ownerOidPlaceholder:'4294967294::oid',ownerRole:b.owner,loginRole:b.login,
  prerequisites:Object.freeze(['exact-before baseline proves every introduced privilege and target role absent',
   'create NOLOGIN owner in installation transaction then obtain and verify its real pg_roles OID before marker substitution',
   'preserve unrelated pre-existing LOGIN privileges; grant it only these fifteen fixed RPC execute permissions',
   'require public schema USAGE for fixed LOGIN and NOLOGIN owner; absence is HOLD until independently commissioned, no blind schema grant/revoke',
   'table/column/sequence GRANT grantor must match original actual object owner; digest EXECUTE grantor must match original function owner; private action bridge EXECUTE grantor and owner must match fixed Source122 process role; no legacy table/function ACL is enlarged for action reads',
   'exact-after proof required before reverse; drop created role only after separately verified owned objects and dependencies are removed',
   'all-writer fencing, identity provenance, native catalog/PG behavior and current Source122 admission remain unproven']),
 });
}
/** Report exact marker locations in JS UTF-16 code units. The marker represents
 * only the freshly created owner role, never the current LOGIN/database OID. */
export function placeholderOffsets(body:string):ReadonlyArray<number>{
 const token='4294967294::oid',out:number[]=[];let i=0;
 while((i=body.indexOf(token,i))!==-1){out.push(i);i+=token.length;}
 return Object.freeze(out);
}
export function describePolicyPatches(b:WelcomePolicyBinding){
 check(b);
 const cases:ReadonlyArray<readonly [WelcomePolicyDefinition,string]>=[['wcs_acl_ok_v0188',old188Acl],['wcs_runtime_ok_v0188',old188Runtime],['wcb_client_runtime_ok_v0190',old190Runtime]];
 return Object.freeze(cases.map(([name,before])=>{const after=patchPolicyDefinition(name,before,b);return Object.freeze({name,before,after,placeholderOffsets:placeholderOffsets(after),shapeMarkers:shapeMarkers(after)});}));
}

/** The installer must substitute both shape markers once per 190 body before
 * any hash is computed. Expected shape comes solely from fixed source DDL in
 * independent control tables, never by copying the current public relations. */
export function shapeMarkers(body:string){
 const query='__WCR_WELCOME_SHAPE_QUERY__',expected='__WCR_WELCOME_SHAPE_JSON__';
 const positions=(token:string)=>{const a:number[]=[];let i=0;while((i=body.indexOf(token,i))!==-1){a.push(i);i+=token.length;}return Object.freeze(a);};
 return Object.freeze({query:positions(query),expected:positions(expected)});
}
export function describeInlinePolicy(b:WelcomePolicyBinding){
 const after=patchInline190Policy(oldInline190,b);
 return Object.freeze({target:'inline190' as const,before:oldInline190,after,placeholderOffsets:placeholderOffsets(after),shapeMarkers:shapeMarkers(after)});
}
