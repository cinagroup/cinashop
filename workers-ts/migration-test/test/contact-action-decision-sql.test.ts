import {describe,it,expect} from 'vitest';
import {renderContactActionDecisionTables,renderContactActionDecisionCandidate} from '../../src/migrations/workContactActionDecision';

describe('uninstalled contact action decision source',()=>{
 const table=renderContactActionDecisionTables('welcome_owner','wcb189_123_process');
 const code=renderContactActionDecisionCandidate('welcome_owner','wcb189_123_process');
 it('persists the complete normalized audit but not the original wire',()=>{
  for(const key of ['reason text NOT NULL','risk_accepted boolean NOT NULL','provider_reference_hash text','normalized_hash text NOT NULL'])expect(table).toContain(key);
  expect(table).not.toContain('wire_text');
  expect(code).toContain("'cinashop.contact-action.decision-wire.v230'||chr(10)||p_wire");
  expect(code).not.toContain("(w->>'body') IS JSON");
  expect(code).toContain('ascii(substr(reason_value,i,1))>65535 THEN 2 ELSE 1 END');
 });
 it('requires the exact marker for action and receipt, then removes it before deferred close',()=>{
  expect(code).toContain('m.old_row=to_jsonb(p_old) AND m.new_row=to_jsonb(p_new)');
  expect(code).toContain('m.receipt_row=to_jsonb(NEW)');
  expect(code).toContain('DEFERRABLE INITIALLY DEFERRED');
  expect(code).toContain('DELETE FROM public.wcb_action_decision_marker_v231');
  expect(code).toContain('GRANT SELECT,INSERT,DELETE ON TABLE public.wcb_action_decision_marker_v231 TO "wcb189_123_process"');
  expect(code).toContain('ALTER TABLE public.wcb_action_decision_marker_v231 OWNER TO "welcome_owner"');
  expect(code).toContain('v.version IS DISTINCT FROM r.version_after');
 });
 it('locks reservation first and checks existing receipt before current action',()=>{
  const reservation=code.indexOf('WHERE request_id=k FOR UPDATE');
  const replay=code.indexOf('IF prior.request_id IS NOT NULL THEN');
  const current=code.indexOf('SELECT * INTO STRICT a FROM public.work_contact_action_outbox');
  expect(reservation).toBeGreaterThan(0);expect(replay).toBeGreaterThan(reservation);expect(current).toBeGreaterThan(replay);
 });
 it('restores existing source admission and rejects active leases before marking a fresh action',()=>{
  const replay=code.indexOf('IF prior.request_id IS NOT NULL THEN');
  const admission=code.indexOf('public.wcs_source_fence_v0188(sc) IS DISTINCT FROM true');
  const lease=code.indexOf("lease_value.phase IS DISTINCT FROM 'IDLE'");
  const marker=code.indexOf('INSERT INTO public.wcb_action_decision_marker_v231');
  expect(admission).toBeGreaterThan(replay);expect(marker).toBeGreaterThan(admission);expect(marker).toBeGreaterThan(lease);
  expect(code).toContain('sc.maintenance_role_oid IS DISTINCT FROM scope_owner');
  expect(code).toContain('pol.maintenance_role_oid IS DISTINCT FROM scope_owner');
  expect(code).toContain("public.wcs_config_scalar_v0188('wechat_work_corpid') IS DISTINCT FROM ref->>'corpId'");
  expect(code).toContain("q.lease_version=lease_value.lease_version AND q.state='BEGUN'");
 });
 it('rejects welcome retries and requires an exact version increment',()=>{
  expect(code).toContain("a.action_type='WELCOME_SEND'");
  expect(code).toContain("'version_after',v.version+1");
  expect(table).toContain('version_after=version_before+1');
 });
});
