import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { renderSource122Admission, SOURCE122_0195_SHA256 } from '../../src/migrations/WelcomeCatalogAdmission';

const sourcePath = new URL('../fixture/0195_work_callback_other_source122.sql', import.meta.url);
const source = readFileSync(sourcePath, 'utf8');
const binding = { database:'testdb',databaseOid:123,installer:'offline_owner',installerOid:456,freshWriterOwner:'welcome_writer' };
describe('Source122 admission fragments (source only)', () => {
 it('refuses wrong source, invalid identifier and invalid OID', () => {
  expect(SOURCE122_0195_SHA256).toBe('a3e91cff1ab3ac8f3ac049653322022b3558bca9d2e9e24d989e1709b57c3028');
  expect(createHash('sha256').update(source,'utf8').digest('hex')).toBe(SOURCE122_0195_SHA256);
  expect(() => renderSource122Admission(source+' ',binding)).toThrow('admission_source122_mismatch');
  expect(() => renderSource122Admission(source,{...binding,database:'bad\'name'})).toThrow('admission_identifier_invalid');
  expect(() => renderSource122Admission(source,{...binding,databaseOid:0})).toThrow('admission_oid_invalid');
  expect(() => renderSource122Admission(source,{...binding,freshWriterOwner:'offline_owner'})).toThrow('admission_owner_not_distinct');
 });
 it('requires exact target, 0195 lock, protected source tables and no existing writer', () => {
  const x=renderSource122Admission(source,binding);const sql=x.lockAndFreshChecks;
  expect(sql).toContain("current_database() IS DISTINCT FROM 'testdb'");
  expect(sql).toContain('731746,4');expect(sql).toContain('731626,42');expect(sql).toContain('731626,38');
  expect(sql.indexOf('731746,4')).toBeLessThan(sql.indexOf('731626,42'));
  expect(sql).toContain('work-callback-other-maintenance:v0195');
  expect(sql).toContain("'work_welcome_relation'");expect(sql).toContain("'work_contact_action_receipt'");
  expect(sql).toContain("rolname='welcome_writer'");expect(sql).toContain('ACCESS EXCLUSIVE MODE NOWAIT');
  expect(x.lockAndFreshChecks).toBe(x.profileAndLocks+x.freshChecks);expect(x.profileAndLocks).not.toContain("rolname='welcome_writer'");expect(x.freshChecks).toContain("rolname='welcome_writer'");
 });
 it('rejects a 222 model and verifies exact bodies before invoking runtime', () => {
  const check=renderSource122Admission(source,binding).exactBeforeChecks;
  expect(check).toContain('jsonb_array_length(wcr_before_rendered_functions)<>224');
  expect(check).toContain('p.prosrc COLLATE "C" IS NOT DISTINCT FROM wcr_admission_function.body COLLATE "C"');
  expect(check.indexOf('source122 exact before function mismatch')).toBeLessThan(check.indexOf('public.wcb_runtime_ok_v0189()'));
  expect(check).toContain('source122 before runtime/catalog mismatch');expect(check).toContain('public.wcb_other_runtime_ok_v0195()');
 });
});
