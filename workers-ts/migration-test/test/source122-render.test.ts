import {URL} from 'node:url';
import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {extractSource122Templates,renderSource122ModelBlock} from '../../src/migrations/source122-render';
const source=readFileSync(new URL('../fixture/0195_work_callback_other_source122.sql',import.meta.url),'utf8');
const structures={188:'wcr_s188',189:'wcr_s189',190:'wcr_s190',191:'wcr_s191',192:'wcr_s192',193:'wcr_s193',194:'wcr_s194'} as const;
const defs=extractSource122Templates(source);
const root=defs.definitions[190].find(x=>x.name==='wcb_client_runtime_ok_v0190')!;
const acl=defs.definitions[188].find(x=>x.name==='wcs_acl_ok_v0188')!;
const anchor=defs.inline190.slice(0,160);
const runtimePatch={target:190 as const,name:root.name,before:root.body,after:root.body+'\n-- 4294967294::oid __WCR_WELCOME_SHAPE_JSON__'};
const inlinePatch={target:'inline190' as const,before:anchor,after:anchor+'\n-- 4294967294::oid __WCR_WELCOME_SHAPE_JSON__'};
describe('Source122 raw model and source-only renderer',()=>{
 it('extracts exact source model and distinct root-inline template',()=>{
  expect(Object.values(defs.definitions).map(x=>x.length)).toEqual([42,19,23,48,24,28,38,2]);
  expect(defs.inline190).not.toBe(root.body);
  expect(()=>extractSource122Templates(source+' ')).toThrow(/source_hash/);
 });
 it('produces normalized descriptors and preserves original Source122 model',()=>{
  const {block}=renderSource122ModelBlock(source,[],'wcr_result',structures);
  expect(block).toContain('all_defs:=after222||rendered195;');
  expect(block).toContain("'rendered_functions',wcr_output_defs");
  expect(block).toContain("COALESCE(x.v->>'role_prefix','wcb189')");
  expect(block).toContain("encode(sha256(convert_to(x.v->>'body','UTF8')),'hex')");
  expect(block).toContain("'canonical',canonical102,'slots',slots102");
  expect(block).toContain('SELECT oid INTO owner_oid FROM pg_catalog.pg_roles WHERE rolname=current_user');
  expect(block).toContain("prefix:='wcb189_'||db::text||'_'");
  expect(block).not.toContain('0195 genuine PG16 owner LOGIN offline maintenance required');
 });
 it('requires exact paired header and reset189 patches before worker re-render',()=>{
  const header=defs.definitions[189].find(x=>x.name==='wcb_runtime_ok_v0189')!;
  const reset=defs.resetDefinitions189.find(x=>x.name==='wcb_runtime_ok_v0189')!;
  expect(reset.body).not.toBe(header.body);
  const h={target:189 as const,name:header.name,before:header.body,after:header.body+'\n-- header189'},r={target:'reset189' as const,name:reset.name,before:reset.body,after:reset.body+'\n-- reset189'};
  expect(()=>renderSource122ModelBlock(source,[h],'wcr_result',structures)).toThrow(/reset189_pair/);
  expect(()=>renderSource122ModelBlock(source,[r],'wcr_result',structures)).toThrow(/reset189_pair/);
  expect(()=>renderSource122ModelBlock(source,[h,{...r,before:header.body}],'wcr_result',structures)).toThrow(/reset189_before/);
  const {block}=renderSource122ModelBlock(source,[h,r],'wcr_result',structures);
  expect(block.indexOf('header patch mismatch')).toBeLessThan(block.indexOf("old_pinned:='[]'::jsonb"));
  expect(block.indexOf('reset189 patch anchor mismatch')).toBeGreaterThan(block.indexOf("old_pinned:='[]'::jsonb"));
  expect(block.indexOf('reset189 patch anchor mismatch')).toBeLessThan(block.indexOf("canonical102:='[]'::jsonb"));
 });
 it('requires each 194 guard header/reset pair before either rendering stage',()=>{
  const statement=defs.definitions[194].find(x=>x.name==='wcb_action_statement_guard_v0194')!;
  const row=defs.resetDefinitions194.find(x=>x.name==='wcb_action_row_guard_v0194')!;
  const h={target:194 as const,name:statement.name,before:statement.body,after:statement.body+'\n-- changed statement'},r={target:'reset194' as const,name:statement.name,before:statement.body,after:statement.body+'\n-- changed statement'};
  expect(()=>renderSource122ModelBlock(source,[h],'wcr_result',structures)).toThrow(/reset194_pair/);
  expect(()=>renderSource122ModelBlock(source,[r],'wcr_result',structures)).toThrow(/reset194_pair/);
  expect(()=>renderSource122ModelBlock(source,[h,{...r,name:row.name,before:row.body}],'wcr_result',structures)).toThrow(/reset194_pair/);
  const {block}=renderSource122ModelBlock(source,[h,r],'wcr_result',structures);
  expect(block.indexOf('defs194:=jsonb_set')).toBeLessThan(block.indexOf("old_pinned:='[]'::jsonb"));
  expect(block.indexOf('reset194 patch anchor mismatch')).toBeGreaterThan(block.indexOf("old_pinned:='[]'::jsonb"));
  expect(block.indexOf('reset194 patch anchor mismatch')).toBeLessThan(block.lastIndexOf('INTO runtime194 FROM jsonb_to_recordset(defs194)'));
 });
 it('checks all external variable identifiers and collisions',()=>{
  expect(()=>renderSource122ModelBlock(source,[],'unsafe',structures)).toThrow(/variables/);
  expect(()=>renderSource122ModelBlock(source,[],'wcr_s188',structures)).toThrow(/variables/);
  expect(()=>renderSource122ModelBlock(source,[],'wcr_writer_oid',structures,'wcr_writer_oid')).toThrow(/variables/);
 });
 it('requires exact header body and inline pair for runtime190',()=>{
  expect(()=>renderSource122ModelBlock(source,[{target:188,name:acl.name,before:'wrong',after:'new'}],'wcr_result',structures)).toThrow(/patch_before/);
  expect(()=>renderSource122ModelBlock(source,[runtimePatch],'wcr_result',structures,'wcr_writer_oid','wcr_expected_welcome_shape')).toThrow(/inline190_pair/);
  expect(()=>renderSource122ModelBlock(source,[inlinePatch],'wcr_result',structures,'wcr_writer_oid','wcr_expected_welcome_shape')).toThrow(/inline190_pair/);
 });
 it('requires commissioned OID and shape substitutions and rejects unresolved query',()=>{
  expect(()=>renderSource122ModelBlock(source,[runtimePatch,inlinePatch],'wcr_result',structures)).toThrow(/oid_required/);
  expect(()=>renderSource122ModelBlock(source,[runtimePatch,inlinePatch],'wcr_result',structures,'wcr_writer_oid')).toThrow(/shape_required/);
  expect(()=>renderSource122ModelBlock(source,[{...runtimePatch,after:root.body+'__WCR_WELCOME_SHAPE_QUERY__'},inlinePatch],'wcr_result',structures,'wcr_writer_oid','wcr_expected_welcome_shape')).toThrow(/shape_query_unresolved/);
 });
 it('installs both replacements before the baseline and inline re-render',()=>{
  const {block}=renderSource122ModelBlock(source,[runtimePatch,inlinePatch],'wcr_result',structures,'wcr_writer_oid','wcr_expected_welcome_shape');
  expect(block).toContain("'4294967294::oid',wcr_writer_oid::text||'::oid'");
  expect(block).toContain("'__WCR_WELCOME_SHAPE_JSON__',quote_literal(wcr_expected_welcome_shape::text)");
  expect(block.indexOf("defs190:=jsonb_set")).toBeLessThan(block.indexOf("old_pinned:='[]'::jsonb"));
  expect(block.indexOf("inline_templates102:=jsonb_set")).toBeLessThan(block.indexOf("canonical102:='[]'::jsonb"));
 });
});
