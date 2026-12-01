import {renderContactActionHistoryCandidate} from './workContactActionHistory';
import {renderContactActionCatalogCandidate} from './workContactActionCatalog';
import {renderContactActionReservationCandidate} from './workContactActionReservation';
import {renderContactActionDecisionTables,renderContactActionDecisionCandidate} from './workContactActionDecision';
import {renderContactActionVersionCandidate} from './workContactActionVersion';
import {renderContactActionReadCandidate} from './workContactActionRead';
import {renderWelcomeReservationCandidate} from './workWelcomeReservation';
import {renderWelcomeListCandidate} from './workWelcomeList';
import {renderWelcomeOutcomeCandidate} from './workWelcomeOutcome';
import {createHash} from 'node:crypto';
import {renderWelcomeCrudCandidate, type WelcomeCrudBinding} from './workWelcomeCrud';

/** An unassigned role OID, replaced before ANY model/hash calculation. */
export const WRITER_OID_TEMPLATE = 4294967294;
export const welcomeSignatures = Object.freeze([
 'wcb_welcome_profile_v220()',
 'wcb_welcome_owner_cap_v220(text,public.work_callback_welcome_owner,public.work_callback_welcome_owner)',
 'wcb_welcome_rows_guard_v220()',
 'wcb_welcome_immutable_v220()',
 'wcb_welcome_php_truthy_v220(jsonb)',
 'wcb_welcome_gates_v220(text)',
 'wcb_welcome_read_v220(integer,text)',
 'wcb_welcome_write_v220(text)',
 'wcb_welcome_close_v220()',
 'wcb_welcome_list_v224(text,integer,integer,jsonb,text)',
 'wcb_welcome_wire_close_v225()',
 'wcb_welcome_write_v225(text,text,text)',
 'wcb_welcome_outcome_v225(text,text,integer,text,text)',
 'wcb_welcome_reservation_guard_v227()',
 'wcb_welcome_reservation_close_v227()',
 'wcb_welcome_reserve_v227(text,integer,text,text)',
 'wcb_welcome_discover_v227(text,integer)',
 'wcb_welcome_settle_v227(text,integer,text,text,text)',
 'wcb_welcome_write_v227(text,text,text)',
 'wcb_action_read_bridge_v229(text,text,jsonb)',
 'wcb_action_list_v229(text,jsonb)',
 'wcb_action_context_v229(text,integer)',
 'wcb_action_version_capture_v230()',
 'wcb_action_catalog_v231()',
 'wcb_action_decision_receipt_immutable_v231()',
 'wcb_action_reference_v231(text)',
 'wcb_action_decision_gates_v231(text)',
 'wcb_action_reservation_guard_v231()',
 'wcb_action_reserve_v231(text,integer,text,text)',
 'wcb_action_discover_v231(text,integer)',
 'wcb_action_settle_v231(text,integer,text,text,text)',
 'wcb_action_reservation_check_v231(uuid)',
 'wcb_action_reservation_close_v231()',
 'wcb_action_outcome_v231(text,integer,text,text,text)',
 'wcb_action_decision_statement_ok_v231()',
 'wcb_action_decision_row_ok_v231(public.work_contact_action_outbox,public.work_contact_action_outbox)',
 'wcb_action_decision_receipt_guard_v231()',
 'wcb_action_decision_marker_close_v231()',
 'wcb_action_decide_private_v231(jsonb,text,text)',
 'wcb_action_decide_v231(text,text,text)',
 'wcb_action_history_v233(text,integer,text,jsonb)',
] as const);
export const sqlLiteral=(s:string):string=>"'"+s.replace(/'/g,"''")+"'";
export interface WelcomeObjectFunction {
 name:string; signature:string; body:string; language:string;
 volatility:string; security:string; args:string; returns:string;
}
/** Parse only the DDL produced by our fixed v220 renderer, never target pg_proc. */
export function describeWelcomeObjects(binding:WelcomeCrudBinding) {
 if(binding.ownerOid!==WRITER_OID_TEMPLATE)throw Error('catalog_owner_template_required');
 const ddl=renderWelcomeCrudCandidate(binding)+renderWelcomeListCandidate(binding.owner)+renderWelcomeOutcomeCandidate(binding.owner)+renderWelcomeReservationCandidate(binding.owner)+renderContactActionReadCandidate(binding.owner,`wcb189_${binding.databaseOid}_process`)+renderContactActionVersionCandidate(binding.owner,`wcb189_${binding.databaseOid}_process`)+renderContactActionCatalogCandidate(binding.owner,`wcb189_${binding.databaseOid}_process`)+renderContactActionDecisionTables(binding.owner,`wcb189_${binding.databaseOid}_process`)+renderContactActionReservationCandidate(binding.owner,`wcb189_${binding.databaseOid}_process`)+renderContactActionDecisionCandidate(binding.owner,`wcb189_${binding.databaseOid}_process`)+renderContactActionHistoryCandidate(binding.owner);
 const functions:WelcomeObjectFunction[]=[];
 const pattern=/^CREATE (OR REPLACE )?FUNCTION public\.([a-z0-9_]+)\(([^\n]*)\) RETURNS ([a-z0-9_]+)\s+LANGUAGE (plpgsql|sql)([^\n]*?) AS (\$[a-z]+\$)([\s\S]*?)\7;/gm;
 const guards:WelcomeObjectFunction[]=[];
 for(const m of ddl.matchAll(pattern)) {
  const args=m[3];
  const types=args===''?'':args.split(',').map(a=>a.trim().replace(/^[a-z0-9_]+\s+/, '')).join(',');
  const item={name:m[2],signature:`${m[2]}(${types})`,body:m[8],language:m[5],volatility:/\bIMMUTABLE\b/.test(m[6])?'IMMUTABLE':/\bSTABLE\b/.test(m[6])?'STABLE':'VOLATILE',security:/\bSECURITY DEFINER\b/.test(m[6])?'DEFINER':'INVOKER',args,returns:m[4]};
  if(m[1])guards.push(item);else functions.push(item);
 }
 if(functions.length!==41||new Set(functions.map(x=>x.signature)).size!==41||functions.some((f,i)=>f.signature!==welcomeSignatures[i])||guards.length!==1||guards[0].signature!=='wcb_client_row_guard_v0190()')throw Error('catalog_fixed_ddl_function_mismatch');
 const tables=[...ddl.matchAll(/^CREATE TABLE public\.(wcb_welcome_[a-z_]+_v(?:220|225|227)|(?:wcb_action_version_v230|wcb_action_decision_receipt_v231|wcb_action_reservation_v231|wcb_action_decision_marker_v231))\s*\([\s\S]*?\);$/gm)].map(m=>({name:m[1],ddl:m[0]}));
 if(tables.length!==9||tables.map(t=>t.name).join(',')!=='wcb_welcome_tx_cap_v220,wcb_welcome_receipt_v220,wcb_welcome_tombstone_v220,wcb_welcome_wire_v225,wcb_welcome_reservation_v227,wcb_action_version_v230,wcb_action_decision_receipt_v231,wcb_action_reservation_v231,wcb_action_decision_marker_v231')throw Error('catalog_fixed_ddl_table_mismatch');
 const indexes=[...ddl.matchAll(/^CREATE UNIQUE INDEX ([a-z0-9_]+) ON public\.([a-z0-9_]+)\([^\n]+\);$/gm)].map(m=>({name:m[1],table:m[2],ddl:m[0]}));
 if(indexes.length!==2||indexes[0].name!=='wcb_welcome_reservation_active_v227'||indexes[0].table!=='wcb_welcome_reservation_v227'||indexes[1].name!=='wcb_action_reservation_active_v231'||indexes[1].table!=='wcb_action_reservation_v231')throw Error('catalog_fixed_index_mismatch');
 return Object.freeze({indexes:Object.freeze(indexes.map(i=>Object.freeze(i))),ddl,ddlSha256:createHash('sha256').update(ddl,'utf8').digest('hex'),functions:Object.freeze(functions.map(f=>Object.freeze(f))),tables:Object.freeze(tables.map(t=>Object.freeze(t))),patchedOwnerGuard:Object.freeze(guards[0]),expectedBodies:Object.freeze(Object.fromEntries(functions.map(f=>[f.name,f.body])))});
}

/** Match complete physical column/constraint/index definitions against nine
 * temporary tables constructed from fixed source DDL. Names are normalized only
 * by the exact table prefix; no public object supplies an expected value. */
const welcomeTableNames=['wcb_welcome_tx_cap_v220','wcb_welcome_receipt_v220','wcb_welcome_tombstone_v220','wcb_welcome_wire_v225','wcb_welcome_reservation_v227','wcb_action_version_v230','wcb_action_decision_receipt_v231','wcb_action_reservation_v231','wcb_action_decision_marker_v231'] as const;
export function welcomeShapeSnapshotQuery(schema:'public'|'expected'):string {
 const prefix=schema==='expected'?'wcr221_':'';
 const target=schema==='expected'?'pg_temp.wcr221_wcb_welcome_receipt_v220':'public.wcb_welcome_receipt_v220';
 // Normalize only our exact FK to our exact independently built receipt PK.
 // A same-name relation in another schema or a different unique index fails.
 const exactFk=`c.relname='${prefix}wcb_welcome_wire_v225' AND k.conname='${prefix}wcb_welcome_wire_v225_request_id_fkey' AND k.contype='f' AND k.confrelid=to_regclass('${target}') AND EXISTS(SELECT 1 FROM pg_catalog.pg_index ri JOIN pg_catalog.pg_class ric ON ric.oid=ri.indexrelid WHERE ri.indexrelid=k.conindid AND ri.indrelid=k.confrelid AND ri.indisprimary AND ric.relname='${prefix}wcb_welcome_receipt_v220_pkey')`;
 const ref=`CASE WHEN ${exactFk} THEN 'fixed-welcome-receipt-primary-key' ELSE k.confrelid::text END`;
 const index=`CASE WHEN ${exactFk} THEN 'fixed-welcome-receipt-primary-key' WHEN k.contype IN ('p','u','x') AND EXISTS(SELECT 1 FROM pg_catalog.pg_index li JOIN pg_catalog.pg_class lic ON lic.oid=li.indexrelid WHERE li.indexrelid=k.conindid AND li.indrelid=c.oid AND lic.relnamespace=c.relnamespace AND lic.relname=k.conname) THEN substring(k.conname from ${prefix.length+1}) ELSE k.conindid::text END`;
 return`SELECT COALESCE(jsonb_agg(jsonb_build_object(
 'table',substring(c.relname from ${prefix.length+1}),
 'columns',(SELECT jsonb_agg(jsonb_build_array(a.attnum,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attisdropped,a.attidentity,a.attgenerated,a.attcollation,a.attstorage,a.attcompression,a.attislocal,a.attinhcount,a.atthasmissing,a.attmissingval,pg_catalog.pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum) FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=c.oid AND a.attnum>0),
 'constraints',(SELECT COALESCE(jsonb_agg(jsonb_build_array(substring(k.conname from ${prefix.length+1}),k.contype,k.conkey,k.confkey,${ref},${index},k.confupdtype,k.confdeltype,k.confmatchtype,k.conpfeqop,k.conppeqop,k.conffeqop,k.conexclop,k.condeferrable,k.condeferred,k.convalidated,k.connoinherit,k.conislocal,k.coninhcount,k.conparentid,pg_catalog.pg_get_expr(k.conbin,k.conrelid)) ORDER BY k.conname COLLATE "C"),'[]'::jsonb) FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid),
 'indexes',(SELECT COALESCE(jsonb_agg(jsonb_build_array(substring(ic.relname from ${prefix.length+1}),ic.relam,ic.relkind,ic.reloptions,i.indnatts,i.indnkeyatts,i.indisunique,i.indnullsnotdistinct,i.indisprimary,i.indisexclusion,i.indimmediate,i.indisclustered,i.indisvalid,i.indcheckxmin,i.indisready,i.indislive,i.indisreplident,i.indkey::text,i.indcollation::text,i.indclass::text,i.indoption::text,pg_catalog.pg_get_expr(i.indexprs,i.indrelid),pg_catalog.pg_get_expr(i.indpred,i.indrelid)) ORDER BY ic.relname COLLATE "C"),'[]'::jsonb) FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class ic ON ic.oid=i.indexrelid WHERE i.indrelid=c.oid)
 ) ORDER BY c.relname COLLATE "C"),'[]'::jsonb) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE ${schema==='public'?"n.nspname='public'":'n.oid=pg_catalog.pg_my_temp_schema()'} AND c.relname IN (${welcomeTableNames.map(t=>sqlLiteral(prefix+t)).join(',')})`;
}
export function renderWelcomeObjectShapeControls(objects:ReturnType<typeof describeWelcomeObjects>) {
 const receiptReference='REFERENCES public.wcb_welcome_receipt_v220(request_id)';
 const tempDdl=(t:{name:string;ddl:string}):string=>{
  let ddl=t.ddl.replace(`CREATE TABLE public.${t.name}`,`CREATE TEMP TABLE pg_temp.wcr221_${t.name}`);
  // Explicit names do not inherit the temporary table prefix automatically.
  // Normalize this fixed source constraint before building the independent model.
  const versionConstraint='CONSTRAINT wcb_action_version_values_v230 CHECK';
  if(t.name==='wcb_action_version_v230'){
   if(ddl.split(versionConstraint).length!==2)throw Error('catalog_action_version_constraint_anchor_mismatch');
   ddl=ddl.replace(versionConstraint,'CONSTRAINT wcr221_wcb_action_version_values_v230 CHECK');
  }else if(ddl.includes(versionConstraint))throw Error('catalog_action_version_constraint_anchor_mismatch');
  const decisionConstraint='CONSTRAINT wcb_action_decision_receipt_shape_v231 CHECK';
  if(t.name==='wcb_action_decision_receipt_v231'){if(ddl.split(decisionConstraint).length!==2)throw Error('catalog_action_receipt_constraint_anchor_mismatch');ddl=ddl.replace(decisionConstraint,'CONSTRAINT wcr221_wcb_action_decision_receipt_shape_v231 CHECK');}
  else if(ddl.includes(decisionConstraint))throw Error('catalog_action_receipt_constraint_anchor_mismatch');
  const count=ddl.split(receiptReference).length-1;
  if(t.name==='wcb_welcome_wire_v225'){
   if(count!==1)throw Error('catalog_wire_reference_anchor_mismatch');
   ddl=ddl.replace(receiptReference,'REFERENCES pg_temp.wcr221_wcb_welcome_receipt_v220(request_id)');
  }else if(count!==0)throw Error('catalog_wire_reference_anchor_mismatch');
  return ddl;
 };
 const indexSetup=objects.indexes.map(i=>{
  const anchor=`CREATE UNIQUE INDEX ${i.name} ON public.${i.table}`;
  if(i.ddl.split(anchor).length!==2)throw Error('catalog_index_anchor_mismatch');
  return `IF to_regclass('pg_temp.wcr221_${i.name}') IS NOT NULL THEN RAISE EXCEPTION 'welcome expected index collision'; END IF;\n`+i.ddl.replace(anchor,`CREATE UNIQUE INDEX wcr221_${i.name} ON pg_temp.wcr221_${i.table}`);
 }).join('\n');
 const setup=objects.tables.map(t=>`IF to_regclass('pg_temp.wcr221_${t.name}') IS NOT NULL THEN RAISE EXCEPTION 'welcome expected object collision'; END IF;\n${tempDdl(t)}`).join('\n');
 return Object.freeze({
  declarations:'wcr_expected_welcome_shape jsonb;',
  setup:setup+`\n${indexSetup}\nSELECT q.v INTO wcr_expected_welcome_shape FROM (${welcomeShapeSnapshotQuery('expected')}) q(v);\nIF jsonb_array_length(wcr_expected_welcome_shape)<>9 THEN RAISE EXCEPTION 'welcome independent shape incomplete'; END IF;`,
  check:`IF (${welcomeShapeSnapshotQuery('public')}) IS DISTINCT FROM wcr_expected_welcome_shape OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN (${objects.tables.map(t=>sqlLiteral(t.name)).join(',')}) AND (c.relkind<>'r' OR c.relpersistence<>'p' OR c.relowner<>wcr_writer_oid OR c.relispartition OR c.relrowsecurity OR c.relforcerowsecurity OR c.reloptions IS NOT NULL OR c.reloftype<>0 OR c.relreplident<>'d' OR EXISTS(SELECT 1 FROM pg_catalog.pg_inherits h WHERE h.inhrelid=c.oid OR h.inhparent=c.oid) OR EXISTS(SELECT 1 FROM pg_catalog.pg_rewrite r WHERE r.ev_class=c.oid))) THEN RAISE EXCEPTION 'welcome exact new table shape mismatch'; END IF;`,
  cleanup:[...objects.tables].reverse().map(t=>`DROP TABLE pg_temp.wcr221_${t.name};`).join('\n'),
 });
}
