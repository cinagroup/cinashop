import {describe,it,expect} from 'vitest';
import {renderContactActionHistoryCandidate} from '../../src/migrations/workContactActionHistory';
import {renderContactActionReadCandidate} from '../../src/migrations/workContactActionRead';

describe('uninstalled partial contact-action history source',()=>{
 const sql=renderContactActionHistoryCandidate('welcome_writer');
 it('binds fixed identity, gate sequence and explicit partial coverage',()=>{
  expect(sql).toContain('wcb_action_history_v233(p_corp text,p_action integer,p_action_key text,p_query jsonb)');
  expect(sql.indexOf('wcb_welcome_profile_v220()')).toBeLessThan(sql.indexOf('wcb_action_decision_gates_v231(p_corp)'));
  const bridge=renderContactActionReadCandidate('welcome_writer','wcb189_111_process');
  expect(sql.indexOf('wcb_action_decision_gates_v231(p_corp)')).toBeLessThan(sql.indexOf("wcb_action_read_bridge_v229(p_corp,'history-scope','{}'::jsonb)"));
  expect(sql.indexOf("wcb_action_read_bridge_v229(p_corp,'history-scope','{}'::jsonb)")).toBeLessThan(sql.indexOf('WITH selected AS MATERIALIZED'));
  expect(bridge).toContain("p_purpose='history-scope'");expect(bridge).toContain("p_query IS DISTINCT FROM '{}'::jsonb");
  expect(bridge).toContain("wcs_config_scalar_v0188('wechat_work_corpid') IS DISTINCT FROM p_corp");expect(bridge).toContain('q.retired_at=0');
  expect(sql).toContain("ARRAY['page','limit','coverage']");expect(sql).toContain("'decision-receipts-only'");expect(sql).toContain("'legacyAvailability','unavailable'");
  expect(sql).toContain('r.corp_id COLLATE "C"=p_corp COLLATE "C"');expect(sql).toContain('r.action_id=p_action');expect(sql).toContain('r.action_key COLLATE "C"=p_action_key COLLATE "C"');
  expect(sql).not.toContain('work_contact_action_audit');expect(sql).not.toContain('work_contact_action_outbox');
 });
 it('uses one materialized source for count and bounded deterministic page',()=>{
  expect(sql).toContain('WITH selected AS MATERIALIZED');expect(sql).toContain('FROM selected ORDER BY add_time DESC,audit_id::text COLLATE "C" ASC LIMIT v_limit');expect(sql).toContain('count(*) INTO v_result,v_count FROM selected');
  expect(sql).toContain('v_page>100000 OR v_limit>100');expect(sql).toContain("'decision_receipt:'||p.audit_id::text");
 });
 it('projects audit facts without credential, transaction or raw wire',()=>{
  for(const key of ['sourceKind','sourceId','tieKey','corpId','actorId','actionId','actionKey','actionType','versionBefore','versionAfter','requestKey','requestHash','wireFingerprint','operation','fromStatus','toStatus','reason','riskAccepted','providerReferenceHash','occurredAt'])expect(sql).toContain(`'${key}'`);
  expect(sql).toContain("'requestHash',p.normalized_hash");expect(sql).toContain("'wireFingerprint',p.fingerprint");expect(sql).not.toContain("'credential_hash'");expect(sql).not.toContain("'nonce'");expect(sql).toContain('REVOKE ALL ON FUNCTION public.wcb_action_history_v233');
 });
 it('rejects role names that could affect generated DDL',()=>{expect(()=>renderContactActionHistoryCandidate('x;DROP')).toThrow();});
});
