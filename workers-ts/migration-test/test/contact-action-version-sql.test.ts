import {describe,it,expect} from 'vitest';
import {renderContactActionVersionCandidate} from '../../src/migrations/workContactActionVersion';

describe('action version installation source contract',()=>{
 const source=renderContactActionVersionCandidate('welcome_owner','wcb189_123_process');
 it('backfills while externally locked, then attaches a row trigger',()=>{
  const bootstrap=source.indexOf('SELECT id,action_key,corp_id,1,false FROM public.work_contact_action_outbox');
  const trigger=source.indexOf('CREATE TRIGGER wca230out_version');
  expect(bootstrap).toBeGreaterThan(0);expect(trigger).toBeGreaterThan(bootstrap);
  expect(bootstrap).toBeLessThan(source.indexOf('ALTER TABLE public.wcb_action_version_v230 OWNER TO'));
  expect(source).toContain('AFTER INSERT OR UPDATE OR DELETE ON public.work_contact_action_outbox');
  expect(source).toContain('TG_RELID IS DISTINCT FROM');
  expect(source).toContain("TG_WHEN<>'AFTER'");expect(source).toContain("TG_LEVEL<>'ROW'");
 });
 it('retains ID tombstones and advances on all update paths with int4 bound',()=>{
  expect(source).toContain('PRIMARY KEY');expect(source).toContain('tombstone boolean NOT NULL');
  expect(source).toContain('WHERE wcb_action_version_v230.tombstone AND wcb_action_version_v230.version<2147483647');
  expect(source).toContain('SET version=version+1,tombstone=true');
  expect(source).toContain('SET version=version+1 WHERE action_id=OLD.id');
  expect(source).toContain('NEW.id IS DISTINCT FROM OLD.id');
  expect(source).not.toMatch(/DELETE FROM public\.wcb_action_version_v230/i);
 });
 it('limits process role to read and trigger execution to the controlled owner',()=>{
  expect(source).toContain('GRANT SELECT ON TABLE public.wcb_action_version_v230 TO "wcb189_123_process"');
  expect(source).not.toMatch(/GRANT (?:UPDATE|INSERT|DELETE|ALL).*wcb189_123_process/i);
  expect(source).toContain("current_user IS DISTINCT FROM 'welcome_owner'");
  expect(source).toContain('REVOKE ALL ON FUNCTION public.wcb_action_version_capture_v230() FROM PUBLIC');
 });
 it('rejects invalid or equal role identifiers',()=>{
  expect(()=>renderContactActionVersionCandidate('a";DROP','b')).toThrow();
  expect(()=>renderContactActionVersionCandidate('same','same')).toThrow();
 });
});
