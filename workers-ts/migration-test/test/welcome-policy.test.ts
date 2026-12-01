import {describe,expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {old188Acl,old188Runtime,old190Runtime,oldInline190} from '../../src/migrations/oldPolicyBodies';
import {describePolicyPatches,patchPolicyDefinition,placeholderOffsets,renderPolicyGrants,welcomePolicyTriggers,welcomeFunctionNames,patchInline190Policy,describeInlinePolicy, type WelcomeFunctionName} from '../../src/migrations/welcomeCatalogPolicy';
const expectedBodies=Object.fromEntries(welcomeFunctionNames.map(n=>[n,"BEGIN PERFORM 'a\\b'; END;"])) as Record<WelcomeFunctionName,string>;
const b={database:'candidate_db',databaseOid:7001,login:'welcome_gateway',loginOid:7002,owner:'welcome_writer',ownerOid:4294967294,expectedBodies};
const sha=(x:string)=>createHash('sha256').update(x).digest('hex');
describe('Source122 welcome catalog policy source transformations',()=>{
 it('pins exact 0195 final source before models',()=>{
  expect(sha(old188Acl)).toBe('6eb57b8bd9ca17846cc919d24f3a086e78d441bd7eef9af805d60b0decbf84ff');
  expect(sha(old188Runtime)).toBe('50b7aa065be42c05cd43221db0abcc9adb9a941e32c546b0cbe0287b7ac1c80e');
  expect(sha(old190Runtime)).toBe('1197ed4bb8971905a75edf7318372b6527b2a0b15783e16bf6eb3d5052339b54');
  expect(sha(oldInline190)).toBe('fd8bd14ede115be3d4957468c3b12fcfc14d3e14256f16d991ea00bb4d3915dd');
  expect(()=>patchPolicyDefinition('wcs_runtime_ok_v0188',old188Runtime+' ',b)).toThrow();
 });
 it('permits only scope corp_id UPDATE without grant option from original owner',()=>{
  const a=patchPolicyDefinition('wcs_acl_ok_v0188',old188Acl,b);
  expect(a).toContain("a.attname='corp_id' AND aa.grantee=4294967294::oid AND aa.privilege_type='UPDATE' AND NOT aa.is_grantable AND aa.grantor=owner_oid");
  expect(a).toContain("IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_attribute");
  const r=patchPolicyDefinition('wcs_runtime_ok_v0188',old188Runtime,b);
  expect(r).toContain("x.relname='work_channel_statistics_scope' AND a.attname='corp_id'");
  expect(r).toContain("observed_structure IS NOT DISTINCT FROM expected->0");expect(r).toContain("observed_structure IS NOT DISTINCT FROM expected->1");
 });
 it('adds only fixed role table, digest, sequence and four trigger expectations',()=>{
  const r=patchPolicyDefinition('wcb_client_runtime_ok_v0190',old190Runtime,b);
  for(const [name] of welcomePolicyTriggers)expect(r).toContain(String(name));
  for(const x of ['welcome_rows_v220','welcome_truncate_v220','welcome_relation_rows_v220','welcome_relation_truncate_v220'])expect(r).toContain(x);
  expect(r).toContain("x.name='wcb_welcome_digest_v0190'");expect(r).toContain("x.oid='public.work_welcome_id_seq'::regclass");
  expect(r).toContain("('work_welcome_relation','DELETE')");expect(r).not.toContain("('work_welcome_relation','UPDATE')");
 });
 it('asserts role identity and rejects direct login writes to source or capability',()=>{
  const r=patchPolicyDefinition('wcb_client_runtime_ok_v0190',old190Runtime,b);
  expect(r).toContain("r.oid=4294967294::oid AND r.rolname='welcome_writer'");expect(r).toContain("r.oid=7002::oid AND r.rolname='welcome_gateway'");
  expect(r).toContain('pg_catalog.has_any_column_privilege');expect(r).toContain("('wcb_welcome_tx_cap_v220')");
  expect(r).toContain("'wcb_welcome_read_v220(integer,text)'");expect(r).toContain("'wcb_welcome_write_v220(text)'");
  expect(r).toContain('p.prosrc COLLATE "C" IS NOT DISTINCT FROM z.source_body COLLATE "C"');
  expect(()=>patchPolicyDefinition('wcb_client_runtime_ok_v0190',old190Runtime,{...b,expectedBodies:undefined})).toThrow();
 });
 it('patches the distinct pinned inline190 template through its CTE anchors',()=>{
  expect(()=>patchInline190Policy(oldInline190+' ',b)).toThrow();
  const v=patchInline190Policy(oldInline190,b);
  expect(v).toContain('metadata_row86.name=');expect(v).toContain('table_row108.relname');
  expect(v).toContain('welcome_relation_rows_v220');expect(v).toContain('p.prosrc COLLATE "C" IS NOT DISTINCT FROM z.source_body COLLATE "C"');
 });
 it('requires one fixed shape query and expected JSON marker in each 190 form',()=>{
  const models=describePolicyPatches(b);
  for(const m of models){const expected=m.name==='wcb_client_runtime_ok_v0190'?1:0;expect(m.shapeMarkers.query).toHaveLength(expected);expect(m.shapeMarkers.expected).toHaveLength(expected);}
  const inline=describeInlinePolicy(b);expect(inline.shapeMarkers.query).toHaveLength(1);expect(inline.shapeMarkers.expected).toHaveLength(1);
  for(const [text,marks] of [[inline.after,inline.shapeMarkers] as const,...models.map(m=>[m.after,m.shapeMarkers] as const)]){
   for(const i of marks.query)expect(text.slice(i,i+'__WCR_WELCOME_SHAPE_QUERY__'.length)).toBe('__WCR_WELCOME_SHAPE_QUERY__');
   for(const i of marks.expected)expect(text.slice(i,i+'__WCR_WELCOME_SHAPE_JSON__'.length)).toBe('__WCR_WELCOME_SHAPE_JSON__');
  }
 });
 it('escapes exact fixed bodies and rejects getters or marker injection',()=>{
  const r=patchPolicyDefinition('wcb_client_runtime_ok_v0190',old190Runtime,b);
  expect(r).toContain("E'BEGIN PERFORM ''a\\\\b''; END;'");
  let invoked=false;const accessor={...expectedBodies};Object.defineProperty(accessor,welcomeFunctionNames[0],{enumerable:true,get(){invoked=true;throw Error('getter');}});
  expect(()=>patchPolicyDefinition('wcb_client_runtime_ok_v0190',old190Runtime,{...b,expectedBodies:accessor})).toThrow('policy_bodies_invalid');expect(invoked).toBe(false);
  expect(()=>patchInline190Policy(oldInline190,{...b,expectedBodies:{...expectedBodies,wcb_welcome_profile_v220:'__WCR_WELCOME_SHAPE_QUERY__'}})).toThrow('policy_bodies_invalid');
 });
 it('uses a single domain placeholder, rejects other bindings, reports positions',()=>{
  expect(()=>describePolicyPatches({...b,ownerOid:7003})).toThrow();
  expect(()=>describePolicyPatches({...b,owner:'wcs188_7001_guard'})).toThrow();
  expect(()=>describePolicyPatches({...b,login:'unsafe"'})).toThrow();
  for(const p of describePolicyPatches(b)){expect(p.placeholderOffsets.length).toBeGreaterThan(0);expect(p.placeholderOffsets).toEqual(placeholderOffsets(p.after));for(const i of p.placeholderOffsets)expect(p.after.slice(i,i+15)).toBe('4294967294::oid');}
 });
 it('exposes the reservation-bound writer and seven fixed RPCs while both old writers remain private',()=>{
  const g=renderPolicyGrants(b),r=patchPolicyDefinition('wcb_client_runtime_ok_v0190',old190Runtime,b);
  expect(g.forwardGrants).toContain('GRANT EXECUTE ON FUNCTION public.wcb_welcome_write_v227(text,text,text) TO "welcome_gateway"');
  expect(g.forwardGrants).toContain('GRANT EXECUTE ON FUNCTION public.wcb_welcome_outcome_v225(text,text,integer,text,text) TO "welcome_gateway"');
  expect(g.forwardGrants.join(' ')).not.toContain('GRANT EXECUTE ON FUNCTION public.wcb_welcome_write_v220');
  expect(r).toContain("('wcb_welcome_write_v220(text)','plpgsql','v',true,'jsonb',false,");
  expect(r).toContain("('wcb_welcome_write_v225(text,text,text)','plpgsql','v',true,'jsonb',false,");
  expect(r).toContain("('wcb_welcome_outcome_v225(text,text,integer,text,text)','plpgsql','v',true,'jsonb',true,");
  expect(g.forwardGrants.join(' ')).not.toContain('GRANT EXECUTE ON FUNCTION public.wcb_welcome_write_v225');
  for(const name of ['reserve','discover','settle','write'])expect(g.forwardGrants.join(' ')).toContain('public.wcb_welcome_'+name+'_v227(');
  expect(r).toContain("('wcb_welcome_reservation_guard_v227()','plpgsql','v',true,'trigger',false,");
  expect(r).toContain('welcome_reservation_receipt_close_v227');
  expect(r).toContain('welcome_reservation_wire_close_v227');
  for(const name of ['welcome_wire_receipt_close_v225','welcome_wire_close_v225','welcome_wire_immutable_v225'])expect(r).toContain(name);
 });
 it('limits forward/reverse grants and preserves existing unrelated login grants',()=>{
  const g=renderPolicyGrants(b);
  expect(g.forwardGrants).toContain('GRANT UPDATE (corp_id) ON public.work_channel_statistics_scope TO "welcome_writer"');
  expect(g.forwardGrants).not.toContain('GRANT UPDATE ON public.work_channel_statistics_scope TO "welcome_writer"');
  expect(g.forwardGrants.filter(x=>x.includes('TO "welcome_gateway"'))).toHaveLength(15);
  expect(g.reverseGrants.filter(x=>x.includes('FROM "welcome_gateway"'))).toHaveLength(15);
  expect(g.prerequisites.join(' ')).toContain('exact-before baseline');
 });
});
