import {URL} from 'node:url';
import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {describeWelcomeMemberPolicy} from '../../src/migrations/WelcomeMemberPolicy';
import {renderSource122ModelBlock,extractSource122Templates} from '../../src/migrations/source122-render';
const source=readFileSync(new URL('../fixture/0195_work_callback_other_source122.sql',import.meta.url),'utf8');
const structures={188:'wcr_s188',189:'wcr_s189',190:'wcr_s190',191:'wcr_s191',192:'wcr_s192',193:'wcr_s193',194:'wcr_s194'} as const;
describe('scoped member labels in the full Source122 policy',()=>{
 it('allows precisely three read columns from their original grantor in both distinct 191 bodies',()=>{
  const patches=describeWelcomeMemberPolicy(source,4294967294);
  expect(patches).toHaveLength(3);
  expect(patches[0]!.before).not.toBe(patches[1]!.before);
  for(const patch of patches){
   expect(patch.after).toContain("aa.attname IN('userid','name','corp_id')");
   expect(patch.after).toContain("jsonb_build_array(4294967294::oid,'SELECT',false,owner_oid)");
   expect(patch.after).toContain("aa.attacl IS NOT NULL AND NOT (");
   expect(patch.after).toContain("IS NOT DISTINCT FROM jsonb_build_array");
   expect(patch.after).toContain('<>3');
   expect(patch.after).toContain("pg_catalog.aclexplode(COALESCE(");
   expect(patch.after).not.toContain("GRANT SELECT ON public.work_member");
  }
  expect(()=>describeWelcomeMemberPolicy(source+' ',4294967294)).toThrow(/source_hash/);
  expect(()=>describeWelcomeMemberPolicy(source,123)).toThrow(/owner_template/);
 });
 it('refuses a raw or an inline-only policy and replaces both before the canonical DAG',()=>{
  const patches=describeWelcomeMemberPolicy(source,4294967294);
  for(const patch of patches)expect(()=>renderSource122ModelBlock(source,[patch],'wcr_result',structures,'wcr_writer_oid')).toThrow(/inline191_pair|reset191_pair/);
  const {block}=renderSource122ModelBlock(source,patches,'wcr_result',structures,'wcr_writer_oid');
  expect(block.indexOf('defs191:=jsonb_set')).toBeLessThan(block.indexOf("old_pinned:='[]'::jsonb"));
  expect(block.indexOf('reset191 patch anchor mismatch')).toBeGreaterThan(block.indexOf(" defs191:='"));
  expect(block.indexOf('reset191 patch anchor mismatch')).toBeLessThan(block.indexOf('--SOURCE29'));
  expect(block).toContain("inline_templates102:=jsonb_set(inline_templates102,ARRAY['191']");
  expect(block.indexOf("ARRAY['191'],to_jsonb")).toBeLessThan(block.indexOf("canonical102:='[]'::jsonb"));
  expect(extractSource122Templates(source).inline191).toContain('table_row108.relname');
 });
});
