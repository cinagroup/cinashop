import {describeContactActionDecisionPolicy} from './ContactActionDecisionPolicy';
import {describeContactActionVersionPolicy} from './ContactActionVersionPolicy';
import {describeContactActionOwnerPolicy} from './ContactActionOwnerPolicy';
import {createHash} from 'node:crypto';
import {describeWelcomeMemberPolicy} from './WelcomeMemberPolicy';
import {oldWelcomeOwnerGuardBody} from './oldWelcomeOwnerGuard';
import {describePolicyPatches,describeInlinePolicy,renderPolicyGrants,type WelcomePolicyBinding,type WelcomeFunctionName} from './welcomeCatalogPolicy';
import {renderSource122Admission} from './WelcomeCatalogAdmission';
import {renderSource122Controls} from './Source122Controls';
import {renderSource122ModelBlock,type Source122Patch} from './source122-render';
import {describeWelcomeObjects,renderWelcomeObjectShapeControls,welcomeShapeSnapshotQuery,welcomeSignatures,WRITER_OID_TEMPLATE,sqlLiteral} from './WelcomeCatalogObjects';

export interface WelcomeCatalogTransitionBinding {
 database:string;databaseOid:number;login:string;loginOid:number;
 installer:string;installerOid:number;owner:string;
}
const ident=(s:string)=>{if(typeof s!=='string'||!/^[a-z_][a-z0-9_]{0,62}$/.test(s))throw Error('catalog_transition_identity_invalid');return s;};
const validOid=(n:number)=>{if(!Number.isSafeInteger(n)||n<1||n>4294967295||n===WRITER_OID_TEMPLATE)throw Error('catalog_transition_oid_invalid');return n;};
function prepare(source:string,input:WelcomeCatalogTransitionBinding) {
 for(const name of [input.database,input.login,input.installer,input.owner])ident(name);
 for(const oid of [input.databaseOid,input.loginOid,input.installerOid])validOid(oid);
 if(new Set([input.login,input.installer,input.owner]).size!==3||input.loginOid===input.installerOid)throw Error('catalog_transition_identity_not_distinct');
 const b={...input,ownerOid:WRITER_OID_TEMPLATE};
 const objects=describeWelcomeObjects(b);
 const policy:WelcomePolicyBinding={...b,expectedBodies:objects.expectedBodies as Readonly<Record<WelcomeFunctionName,string>>};
 const shape=renderWelcomeObjectShapeControls(objects),controls=renderSource122Controls(source);
 const admission=renderSource122Admission(source,{database:input.database,databaseOid:input.databaseOid,installer:input.installer,installerOid:input.installerOid,freshWriterOwner:input.owner});
 const resolveQuery=(after:string)=>after.replace('__WCR_WELCOME_SHAPE_QUERY__',welcomeShapeSnapshotQuery('public'));
 const patches:Source122Patch[]=describePolicyPatches(policy).map(p=>({target:p.name.startsWith('wcs_')?188:190,name:p.name,before:p.before,after:resolveQuery(p.after)}));
 patches.push({target:190,name:'wcb_client_row_guard_v0190',before:oldWelcomeOwnerGuardBody,after:objects.patchedOwnerGuard.body});
 patches.push(...describeWelcomeMemberPolicy(source,WRITER_OID_TEMPLATE));
 patches.push(...describeContactActionOwnerPolicy(source));
 patches.push(...describeContactActionVersionPolicy(source));
 patches.push(...describeContactActionDecisionPolicy(source,`wcb189_${input.databaseOid}_process`));
 const inline=describeInlinePolicy(policy);patches.push({target:'inline190',before:inline.before,after:resolveQuery(inline.after)});
 const structures={188:'wcr_structure188',189:'wcr_structure189',190:'wcr_structure190',191:'wcr_structure191',192:'wcr_structure192',193:'wcr_structure193',194:'wcr_structure194'} as const;
 const before=renderSource122ModelBlock(source,[],'wcr_before_model',structures).block;
 const after=renderSource122ModelBlock(source,patches,'wcr_after_model',structures,'wcr_writer_oid','wcr_expected_welcome_shape').block;
 const declarations=`${admission.declarations}\n${controls.declarations}\n${shape.declarations}\nowner_oid oid;db oid;prefix text;expected188 jsonb;old_pinned jsonb;\nwcr_writer_oid oid;wcr_before_model jsonb;wcr_after_model jsonb;wcr_before_rendered_functions jsonb;wcr_function record;wcr_function_config text;\n${Object.values(structures).map(v=>`${v} jsonb;`).join('\n')}`;
 const setup=`SELECT oid INTO owner_oid FROM pg_catalog.pg_roles WHERE rolname=current_user; SELECT oid INTO db FROM pg_catalog.pg_database WHERE datname=current_database();prefix:='wcb189_'||db::text||'_';\n${controls.setup}\n${Object.entries(structures).map(([n,v])=>`${v}:=structure${n};`).join('\n')}\n${shape.setup}`;
 const grants=renderPolicyGrants(policy);
 const exactAfter=`wcr_before_rendered_functions:=wcr_after_model->'rendered_functions';\n${admission.exactBeforeChecks}\n${shape.check}\nIF public.wcb_other_runtime_ok_v0195() IS DISTINCT FROM true THEN RAISE EXCEPTION 'welcome after v0195 runtime mismatch'; END IF;`;
 const replaceFunctions=(model:string)=>`FOR wcr_function IN SELECT value v FROM jsonb_array_elements(${model}->'all_defs') LOOP
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('public.'||(wcr_function.v->>'signature')) AND p.prosrc COLLATE "C" IS NOT DISTINCT FROM (wcr_function.v->>'body') COLLATE "C") THEN
  SELECT string_agg(format(' SET %I=%L',split_part(v,'=',1),substr(v,strpos(v,'=')+1)),'' ORDER BY ord) INTO wcr_function_config FROM jsonb_array_elements_text(COALESCE(wcr_function.v->'config','["search_path=pg_catalog"]'::jsonb)) WITH ORDINALITY x(v,ord);
  EXECUTE format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE %I %s SECURITY %s%s AS %L',wcr_function.v->>'name',wcr_function.v->>'args',wcr_function.v->>'returns',wcr_function.v->>'language',wcr_function.v->>'volatility',wcr_function.v->>'security',wcr_function_config,wcr_function.v->>'body');
 END IF;
END LOOP;`;
 return {b,objects,shape,controls,admission,before,after,declarations,setup,grants,exactAfter,replaceFunctions};
}
/** Generate a reviewable, uninstalled transaction. Never executes or connects.
 * Source122 remains frozen/unaccepted; generated SQL is NOT commissioning,
 * an all-writer freeze, external identity provenance or production permission. */
export function renderWelcomeCatalogTransition(source0195:string,input:WelcomeCatalogTransitionBinding) {
 const p=prepare(source0195,input);
 const sql=`BEGIN;
SET LOCAL search_path=public;
DO $wcr221_transition$
DECLARE ${p.declarations}
BEGIN
${p.admission.lockAndFreshChecks}
${p.setup}
${p.before}
wcr_before_rendered_functions:=wcr_before_model->'rendered_functions';
${p.admission.exactBeforeChecks}
IF public.wcb_other_runtime_ok_v0195() IS DISTINCT FROM true THEN RAISE EXCEPTION 'welcome before v0195 runtime mismatch'; END IF;
${p.grants.roleCreate};
SELECT oid INTO STRICT wcr_writer_oid FROM pg_catalog.pg_roles WHERE rolname='${input.owner}';
IF wcr_writer_oid IN (${input.loginOid}::oid,${input.installerOid}::oid,4294967294::oid) OR NOT pg_catalog.has_schema_privilege(wcr_writer_oid,'public','USAGE') THEN RAISE EXCEPTION 'welcome fresh role/schema mismatch'; END IF;
-- Replace the newly assigned OID before function creation and model hashing.
EXECUTE replace(${sqlLiteral(p.objects.ddl)},'4294967294::oid',wcr_writer_oid::text||'::oid');
${p.grants.forwardGrants.map(g=>g+';').join('\n')}
${p.after}
${p.replaceFunctions('wcr_after_model')}
${p.exactAfter}
${p.shape.cleanup}
${p.controls.cleanup}
END
$wcr221_transition$;
COMMIT;
`;
 return Object.freeze({sql,sha256:createHash('sha256').update(sql,'utf8').digest('hex'),status:'UNINSTALLED_SOURCE_CANDIDATE' as const,model:'Source122-0195:224/6/41' as const,ownerOid:'assigned only inside transaction' as const});
}

/** Rollback is separately rendered only with the exact role OID from the
 * commissioned installation record. Nonempty evidence refuses data loss. */
export function renderWelcomeCatalogRollback(source0195:string,input:WelcomeCatalogTransitionBinding,expectedWriterOid:number) {
 validOid(expectedWriterOid);
 if(expectedWriterOid===input.loginOid||expectedWriterOid===input.installerOid)throw Error('catalog_rollback_oid_not_distinct');
 const p=prepare(source0195,input);
 const dropTriggers=[['wcb_action_decision_receipt_v231','wcad231receipt_insert'],['wcb_action_decision_receipt_v231','wcad231receipt_immutable'],['wcb_action_decision_receipt_v231','wcb_action_reservation_receipt_close_v231'],['wcb_action_reservation_v231','wcb_action_reservation_guard_v231'],['wcb_action_reservation_v231','wcb_action_reservation_truncate_v231'],['wcb_action_reservation_v231','wcb_action_reservation_close_v231'],['wcb_action_decision_marker_v231','wcad231marker_close'],['work_contact_action_outbox','wca230out_version'],['work_welcome','welcome_rows_v220'],['work_welcome','welcome_truncate_v220'],['work_welcome_relation','welcome_relation_rows_v220'],['work_welcome_relation','welcome_relation_truncate_v220'],['wcb_welcome_receipt_v220','welcome_receipt_immutable_v220'],['wcb_welcome_receipt_v220','welcome_receipt_close_v220'],['wcb_welcome_tombstone_v220','welcome_tombstone_immutable_v220'],['wcb_welcome_tombstone_v220','welcome_tombstone_close_v220'],['wcb_welcome_receipt_v220','welcome_wire_receipt_close_v225'],['wcb_welcome_wire_v225','welcome_wire_immutable_v225'],['wcb_welcome_wire_v225','welcome_wire_close_v225'],['wcb_welcome_reservation_v227','welcome_reservation_guard_v227'],['wcb_welcome_reservation_v227','welcome_reservation_truncate_v227'],['wcb_welcome_reservation_v227','welcome_reservation_close_v227'],['wcb_welcome_receipt_v220','welcome_reservation_receipt_close_v227'],['wcb_welcome_wire_v225','welcome_reservation_wire_close_v227']];
 const sql=`BEGIN;
SET LOCAL search_path=public;
DO $wcr221_rollback$
DECLARE ${p.declarations}
BEGIN
${p.admission.profileAndLocks}
wcr_writer_oid:=${expectedWriterOid}::oid;
IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE oid=wcr_writer_oid AND rolname='${input.owner}') THEN RAISE EXCEPTION 'welcome rollback exact installed owner mismatch'; END IF;
${p.objects.tables.map(t=>`LOCK TABLE ONLY public.${t.name} IN ACCESS EXCLUSIVE MODE NOWAIT;`).join('\n')}
${p.setup}
${p.before}
${p.after}
${p.exactAfter}
IF EXISTS(SELECT 1 FROM public.wcb_welcome_tx_cap_v220) OR EXISTS(SELECT 1 FROM public.wcb_welcome_receipt_v220) OR EXISTS(SELECT 1 FROM public.wcb_welcome_tombstone_v220) OR EXISTS(SELECT 1 FROM public.wcb_welcome_wire_v225) OR EXISTS(SELECT 1 FROM public.wcb_welcome_reservation_v227) OR EXISTS(SELECT 1 FROM public.wcb_action_version_v230) OR EXISTS(SELECT 1 FROM public.wcb_action_decision_receipt_v231) OR EXISTS(SELECT 1 FROM public.wcb_action_reservation_v231) OR EXISTS(SELECT 1 FROM public.wcb_action_decision_marker_v231) THEN RAISE EXCEPTION 'welcome rollback refuses committed evidence or capability'; END IF;
${p.grants.reverseGrants.map(g=>g+';').join('\n')}
${dropTriggers.map(([table,trigger])=>`DROP TRIGGER ${trigger} ON public.${table};`).join('\n')}
${p.replaceFunctions('wcr_before_model')}
DROP FUNCTION ${welcomeSignatures.map(s=>'public.'+s).join(',')};
${[...p.objects.tables].reverse().map(t=>`DROP TABLE public.${t.name};`).join('\n')}
DROP ROLE "${input.owner}";
wcr_before_rendered_functions:=wcr_before_model->'rendered_functions';
${p.admission.exactBeforeChecks}
IF public.wcb_other_runtime_ok_v0195() IS DISTINCT FROM true THEN RAISE EXCEPTION 'welcome restored v0195 runtime mismatch'; END IF;
${p.admission.freshChecks}
${p.shape.cleanup}
${p.controls.cleanup}
END
$wcr221_rollback$;
COMMIT;
`;
 return Object.freeze({sql,sha256:createHash('sha256').update(sql,'utf8').digest('hex'),status:'UNINSTALLED_SOURCE_CANDIDATE' as const,expectedWriterOid});
}
