import {URL} from 'node:url';
import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {describeWelcomeObjects,renderWelcomeObjectShapeControls,welcomeShapeSnapshotQuery} from '../../src/migrations/WelcomeCatalogObjects';
import {renderWelcomeCatalogTransition,renderWelcomeCatalogRollback} from '../../src/migrations/WelcomeCatalogTransition';
const source=readFileSync(new URL('../fixture/0195_work_callback_other_source122.sql',import.meta.url),'utf8');
const binding={database:'welcome_fixture',databaseOid:111,login:'welcome_login',loginOid:112,installer:'welcome_installer',installerOid:113,owner:'welcome_writer'};
describe('uninstalled full Source122 welcome transition source',()=>{
 it('derives all forty-one exact bodies and old guard from fixed v220 source',()=>{
  const x=describeWelcomeObjects({...binding,ownerOid:4294967294});
  expect(x.functions).toHaveLength(41);expect(x.tables).toHaveLength(9);expect(x.expectedBodies.wcb_action_history_v233).toContain('decision-receipts-only');expect(x.expectedBodies.wcb_welcome_list_v224).toContain('WITH selected AS MATERIALIZED');
  for(const f of x.functions)expect(x.ddl).toContain(f.body);
  expect(x.expectedBodies.wcb_welcome_write_v220).toContain("SELECT * INTO prior FROM public.wcb_welcome_receipt_v220");
  expect(x.patchedOwnerGuard.body).toContain("IF public.wcb_welcome_owner_cap_v220(TG_OP,OLD,NEW)");
  expect(()=>describeWelcomeObjects({...binding,ownerOid:120})).toThrow('catalog_owner_template_required');
 });
 it('binds the private mixed-owner bridge, both read RPCs and exact 189 header/reset overlays',()=>{
  const objects=describeWelcomeObjects({...binding,ownerOid:4294967294});
  const bridge=objects.functions.find(x=>x.name==='wcb_action_read_bridge_v229')!;
  expect(bridge.volatility).toBe('VOLATILE');
  const forward=renderWelcomeCatalogTransition(source,binding).sql,reverse=renderWelcomeCatalogRollback(source,binding,114).sql;
  expect(forward).toContain("p.proname ~ '^wcb_action_.*_v229$'");
  expect(forward).toContain('reset189 patch anchor mismatch');
  expect(forward).toContain('header patch mismatch');
  expect(forward).toContain("rolname='wcb189_111_process'");
  expect(forward).toContain("CASE WHEN z.sig IN ('wcb_action_read_bridge_v229(text,text,jsonb)'");
  expect(forward).toContain('GRANT EXECUTE ON FUNCTION public.wcb_action_list_v229(text,jsonb) TO "welcome_login"');
  expect(forward).toContain('GRANT EXECUTE ON FUNCTION public.wcb_action_history_v233(text,integer,text,jsonb) TO "welcome_login"');
  expect(forward).toContain("p.proname='wcb_action_history_v233'");
  expect(reverse).toContain('REVOKE EXECUTE ON FUNCTION public.wcb_action_history_v233(text,integer,text,jsonb) FROM "welcome_login"');
  expect(reverse).toContain('public.wcb_action_history_v233(text,integer,text,jsonb)');
  expect(forward).not.toContain('GRANT SELECT ON public.work_contact_action_outbox');
  expect(forward).not.toContain('GRANT EXECUTE ON FUNCTION public.wcb_action_source_valid_v0194');
  expect(forward).not.toContain('GRANT EXECUTE ON FUNCTION public.wcb_action_read_bridge_v229(text,text,jsonb) TO "welcome_login"');
  expect(reverse).toContain('REVOKE EXECUTE ON FUNCTION public.wcb_action_context_v229(text,integer) FROM "welcome_login"');
  expect(reverse).toContain('public.wcb_action_read_bridge_v229(text,text,jsonb)');
 });
 it('uses independent fixed DDL controls rather than public snapshots as expected shape',()=>{
  const shape=renderWelcomeObjectShapeControls(describeWelcomeObjects({...binding,ownerOid:4294967294}));
  expect(shape.setup).toContain('CREATE TEMP TABLE pg_temp.wcr221_wcb_welcome_receipt_v220');
  expect(shape.setup).toContain('n.oid=pg_catalog.pg_my_temp_schema()');
  expect(shape.setup).not.toContain("n.nspname='public'");
  expect(shape.check).toContain(welcomeShapeSnapshotQuery('public'));
  expect(shape.cleanup).not.toContain('CASCADE');
 });
 it('normalizes only the exact sidecar foreign key and its receipt primary index',()=>{
  const shape=renderWelcomeObjectShapeControls(describeWelcomeObjects({...binding,ownerOid:4294967294}));
  expect(shape.setup).toContain('REFERENCES pg_temp.wcr221_wcb_welcome_receipt_v220(request_id)');
  expect(shape.setup).not.toContain('REFERENCES public.wcb_welcome_receipt_v220(request_id)');
  expect(shape.setup.indexOf('CREATE TEMP TABLE pg_temp.wcr221_wcb_welcome_receipt_v220')).toBeLessThan(shape.setup.indexOf('CREATE TEMP TABLE pg_temp.wcr221_wcb_welcome_wire_v225'));
  const actual=welcomeShapeSnapshotQuery('public'),expected=welcomeShapeSnapshotQuery('expected');
  expect(actual).toContain("k.confrelid=to_regclass('public.wcb_welcome_receipt_v220')");
  expect(expected).toContain("k.confrelid=to_regclass('pg_temp.wcr221_wcb_welcome_receipt_v220')");
  for(const q of [actual,expected]){for(const field of ['k.confkey','k.confupdtype','k.confdeltype','k.confmatchtype','k.conparentid','ri.indisprimary','k.conpfeqop','k.conppeqop','k.conffeqop'])expect(q).toContain(field);expect(q).toContain("ELSE k.confrelid::text END");}
  expect(shape.cleanup.indexOf('DROP TABLE pg_temp.wcr221_wcb_welcome_wire_v225')).toBeLessThan(shape.cleanup.indexOf('DROP TABLE pg_temp.wcr221_wcb_welcome_receipt_v220'));
 });
 it('refuses missing or ambiguous fixed wire-reference anchors before shape setup',()=>{
  const x=describeWelcomeObjects({...binding,ownerOid:4294967294}),anchor='REFERENCES public.wcb_welcome_receipt_v220(request_id)';
  for(const changed of ['',anchor+' '+anchor]){
   const tables=x.tables.map(t=>t.name==='wcb_welcome_wire_v225'?{...t,ddl:t.ddl.replace(anchor,changed)}:t);
   expect(()=>renderWelcomeObjectShapeControls({...x,tables})).toThrow('catalog_wire_reference_anchor_mismatch');
  }
 });

 it('builds the active partial unique index solely on its independently declared control table',()=>{
  const objects=describeWelcomeObjects({...binding,ownerOid:4294967294}),shape=renderWelcomeObjectShapeControls(objects);
  expect(objects.indexes).toHaveLength(2);
  expect(shape.setup).toContain("CREATE UNIQUE INDEX wcr221_wcb_welcome_reservation_active_v227 ON pg_temp.wcr221_wcb_welcome_reservation_v227(corp_id,actor_id) WHERE state IN ('reserved','committed')");
  expect(shape.setup).toContain('corp_id text COLLATE "C" NOT NULL');
  expect(shape.setup).toContain('welcome expected index collision');
  expect(shape.setup).toContain('jsonb_array_length(wcr_expected_welcome_shape)<>9');
  const query=welcomeShapeSnapshotQuery('public');
  for(const part of ['i.indisunique','i.indimmediate','i.indisvalid','i.indisready','i.indcollation','i.indclass','i.indoption','i.indpred'])expect(query).toContain(part);
  expect(shape.cleanup.indexOf('wcr221_wcb_welcome_reservation_v227')).toBeLessThan(shape.cleanup.indexOf('wcr221_wcb_welcome_wire_v225'));
  const altered=objects.indexes.map(i=>({...i,ddl:i.ddl.replace('ON public.wcb_welcome_reservation_v227','ON public.other_table')}));
  expect(()=>renderWelcomeObjectShapeControls({...objects,indexes:altered})).toThrow('catalog_index_anchor_mismatch');
 });
 it('admits only a fresh reservation and forbids rollback of even terminal reservation evidence',()=>{
  const forward=renderWelcomeCatalogTransition(source,binding).sql,reverse=renderWelcomeCatalogRollback(source,binding,114).sql;
  expect(forward).toContain("p.proname ~ '^wcb_welcome_.*_v227$'");
  expect(forward).toContain("'wcb_welcome_reservation_active_v227'");
  expect(reverse).toContain('OR EXISTS(SELECT 1 FROM public.wcb_welcome_reservation_v227) OR EXISTS(SELECT 1 FROM public.wcb_action_version_v230) OR EXISTS(SELECT 1 FROM public.wcb_action_decision_receipt_v231) OR EXISTS(SELECT 1 FROM public.wcb_action_reservation_v231) OR EXISTS(SELECT 1 FROM public.wcb_action_decision_marker_v231) THEN');
  for(const name of ['welcome_reservation_guard_v227','welcome_reservation_truncate_v227','welcome_reservation_close_v227','welcome_reservation_receipt_close_v227','welcome_reservation_wire_close_v227'])expect(reverse).toContain(`DROP TRIGGER ${name} ON`);
  expect(reverse).toContain('public.wcb_welcome_settle_v227(text,integer,text,text,text)');
 });
 it('keeps real action versions under full catalog and rollback protection',()=>{
  const objects=describeWelcomeObjects({...binding,ownerOid:4294967294});
  const shape=renderWelcomeObjectShapeControls(objects);
  const forward=renderWelcomeCatalogTransition(source,binding).sql;
  const reverse=renderWelcomeCatalogRollback(source,binding,12345).sql;
  expect(objects.functions.find(f=>f.name==='wcb_action_version_capture_v230')).toMatchObject({returns:'trigger',volatility:'VOLATILE',security:'DEFINER'});
  expect(shape.setup).toContain('CREATE TEMP TABLE pg_temp.wcr221_wcb_action_version_v230');
  expect(shape.setup).toContain('CONSTRAINT wcr221_wcb_action_version_values_v230 CHECK');
  expect(shape.setup).not.toContain('CONSTRAINT wcb_action_version_values_v230 CHECK');
  expect(shape.setup).toContain('jsonb_array_length(wcr_expected_welcome_shape)<>9');
  expect(forward).toContain("has_table_privilege(current_user,'public.work_contact_action_outbox','SELECT')");
  expect(forward).toContain('wca230out_version');
  expect(forward).toContain("WHERE z.name=ap.name");
  expect(forward).not.toContain('GRANT SELECT ON TABLE public.work_contact_action_outbox');
  expect(reverse.indexOf('OR EXISTS(SELECT 1 FROM public.wcb_action_version_v230) OR EXISTS(SELECT 1 FROM public.wcb_action_decision_receipt_v231) OR EXISTS(SELECT 1 FROM public.wcb_action_reservation_v231) OR EXISTS(SELECT 1 FROM public.wcb_action_decision_marker_v231) THEN')).toBeLessThan(reverse.indexOf('DROP TRIGGER wca230out_version ON public.work_contact_action_outbox'));
  expect(reverse.indexOf('DROP TRIGGER wca230out_version ON public.work_contact_action_outbox')).toBeLessThan(reverse.indexOf('DROP FUNCTION public.wcb_welcome_profile_v220'));
 });
 it('rejects changed Source122 and ambiguous or predicted writer identities',()=>{
  expect(()=>renderWelcomeCatalogTransition(source+' ',binding)).toThrow(/source.*mismatch/);
  expect(()=>renderWelcomeCatalogTransition(source,{...binding,owner:binding.installer})).toThrow(/not_distinct/);
  expect(()=>renderWelcomeCatalogTransition(source,{...binding,loginOid:4294967294})).toThrow(/oid_invalid/);
  expect(()=>renderWelcomeCatalogRollback(source,binding,4294967294)).toThrow(/oid_invalid/);
  expect(()=>renderWelcomeCatalogRollback(source,binding,binding.loginOid)).toThrow(/not_distinct/);
 });
 it('keeps full Source122 render and replaces OID/shape before its hash DAG',()=>{
  const x=renderWelcomeCatalogTransition(source,binding);
  expect(x.status).toBe('UNINSTALLED_SOURCE_CANDIDATE');
  expect(x.sql).toContain('SET LOCAL search_path=public;');
  expect(x.sql).toContain('all_defs:=after222||rendered195;');
  expect(x.sql).toContain("'canonical',canonical102,'slots',slots102");
  expect(x.sql.indexOf('source122 exact before function mismatch')).toBeLessThan(x.sql.indexOf('CREATE ROLE "welcome_writer"'));
  expect(x.sql.indexOf('SELECT oid INTO STRICT wcr_writer_oid')).toBeLessThan(x.sql.indexOf("replace($wcr_body_after_"));
  expect(x.sql).toContain("'__WCR_WELCOME_SHAPE_JSON__',quote_literal(wcr_expected_welcome_shape::text)");
  expect(x.sql).not.toContain('__WCR_WELCOME_SHAPE_QUERY__');
  expect(x.sql).toContain("COALESCE(wcr_function.v->'config'");
 });
 it('admits only fresh wire objects and refuses rollback with wire evidence',()=>{
  const forward=renderWelcomeCatalogTransition(source,binding).sql,reverse=renderWelcomeCatalogRollback(source,binding,114).sql;
  expect(forward).toContain("p.proname ~ '^wcb_welcome_.*_v225$'");
  expect(forward).toContain('welcome_wire_receipt_close_v225');
  expect(reverse).toContain('OR EXISTS(SELECT 1 FROM public.wcb_welcome_reservation_v227) OR EXISTS(SELECT 1 FROM public.wcb_action_version_v230) OR EXISTS(SELECT 1 FROM public.wcb_action_decision_receipt_v231) OR EXISTS(SELECT 1 FROM public.wcb_action_reservation_v231) OR EXISTS(SELECT 1 FROM public.wcb_action_decision_marker_v231) THEN');
  expect(reverse.indexOf('DROP TABLE public.wcb_welcome_wire_v225')).toBeLessThan(reverse.indexOf('DROP TABLE public.wcb_welcome_receipt_v220'));
  expect(reverse).toContain('DROP TRIGGER welcome_wire_receipt_close_v225 ON public.wcb_welcome_receipt_v220');
 });
 it('requires exact after before empty-evidence rollback and never cascades public objects',()=>{
  const {sql}=renderWelcomeCatalogRollback(source,binding,114);
  expect(sql).toContain('wcr_writer_oid:=114::oid');
  const refusal=sql.indexOf('welcome rollback refuses committed evidence or capability');
  expect(refusal).toBeGreaterThan(sql.indexOf('welcome after v0195 runtime mismatch'));
  expect(refusal).toBeLessThan(sql.indexOf('REVOKE EXECUTE ON FUNCTION public.wcb_welcome_write_v227'));
  expect(sql.indexOf('DROP TRIGGER welcome_rows_v220')).toBeLessThan(sql.indexOf('DROP FUNCTION public.wcb_welcome_profile_v220'));
  expect(sql).not.toContain('DROP OWNED');expect(sql).not.toMatch(/DROP TABLE public\.[^;]*CASCADE/);
  expect(sql.indexOf('DROP ROLE "welcome_writer"')).toBeLessThan(sql.lastIndexOf('source122 exact before function mismatch'));
 });
});
