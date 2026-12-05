import {describe,it,expect} from 'vitest';
import {renderContactActionReadCandidate} from '../../src/migrations/workContactActionRead';

describe('contact action read candidate source contract',()=>{
 const text=renderContactActionReadCandidate('welcome_owner','wcb189_123_process');
 it('uses one private process-owner bridge and two wrappers',()=>{
  expect(text.indexOf('CREATE FUNCTION public.wcb_action_read_bridge_v229')).toBeLessThan(text.indexOf('CREATE FUNCTION public.wcb_action_list_v229'));
  expect(text).toContain('GRANT EXECUTE ON FUNCTION public.wcb_action_read_bridge_v229(text,text,jsonb) TO "welcome_owner"');
  expect(text).toContain('OWNER TO "wcb189_123_process"');
  expect(text).toContain('RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER');
  expect(text).not.toMatch(/FOR\s+(?:UPDATE|SHARE)/i);
 });
 it('orders category, all maintenance locks, then corp in both wrappers',()=>{
  const order=['pg_advisory_xact_lock(731746,4)','statistics-maintenance:v0188','worker-maintenance:v0189','client-maintenance:v0190','directory-maintenance:v0191','group-chat-maintenance:v0192','external-tag-maintenance:v0193','contact-action-maintenance:v0194','other-maintenance:v0195',"'work-channel-statistics:'||p_corp"];
  for(const block of text.split('PERFORM public.wcb_welcome_profile_v220();').slice(1)) {let before=-1;for(const token of order){const at=block.indexOf(token);expect(at).toBeGreaterThan(before);before=at;}}
 });
 it('requires each distinct runtime and binds source observation without disclosing payload',()=>{
  for(const name of ['wcb_runtime_ok_v0189','wcb_action_runtime_ok_v0194','wcb_other_runtime_ok_v0195'])expect(text).toContain(`public.${name}() IS DISTINCT FROM true`);
  expect(text).toContain('public.wcb_action_source_valid_v0194(q,p_corp,sc.generation,sc.activation_id,false)');
  expect(text).toContain("'observedStateHash',state_hash");
  expect(text).toContain('JOIN public.wcb_action_version_v230 av ON av.action_id=q.id AND av.action_key=q.action_key AND av.corp_id=q.corp_id AND NOT av.tombstone AND av.version>=1');
  expect(text).toContain("'actionVersion',v_version");
  expect(text).toContain('action_row.action_key,v_version,action_row.action_type');
  expect(text).toContain('cinashop.contact-action.observation.v230');
  expect(text).not.toContain("'payload',");
  expect(text).not.toContain("'leaseToken',");
 });
 it('preserves PHP-independent read suggestions while forbidding welcome retry',()=>{
  expect(text).toContain('["CONFIRM_SUCCEEDED","CLOSE"]');
  expect(text).toContain('["CONFIRM_SUCCEEDED","RETRY_WITH_RISK","CLOSE"]');
  expect(text).toContain('["RETRY_WITH_RISK","CLOSE"]');
  expect(text).toContain("'authorization','HOLD'");
 });
 it('rejects malformed owner names',()=>{
  expect(()=>renderContactActionReadCandidate('a";DROP','b')).toThrow();
  expect(()=>renderContactActionReadCandidate('same','same')).toThrow();
 });
});
