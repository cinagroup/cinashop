import {describe,expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {oldWelcomeOwnerGuardBody} from '../../src/migrations/oldWelcomeOwnerGuard';
import {patchWelcomeOwnerGuardV220,renderWelcomeCrudCandidate} from '../../src/migrations/workWelcomeCrud';
const binding={database:'appdb',databaseOid:1,login:'writer_login',loginOid:2,owner:'writer_owner',ownerOid:3};
const sql=renderWelcomeCrudCandidate(binding);
const part=(name:string,end:string)=>sql.split(`CREATE FUNCTION public.${name}`)[1]!.split(end)[0]!;
describe('restricted welcome source renderer',()=>{
 it('starts with exact W owner body and rejects a different old body',()=>{
  expect(createHash('sha256').update(oldWelcomeOwnerGuardBody).digest('hex')).toBe('268e5ebbb7b835da9f6ffc194cd98379d2eca6012d853d76cef5dcbcf60d796d');
  expect(()=>patchWelcomeOwnerGuardV220(oldWelcomeOwnerGuardBody+' ',binding)).toThrow();
  const result=patchWelcomeOwnerGuardV220(oldWelcomeOwnerGuardBody,binding);
  const originalSuffix=" IF TG_OP IN('DELETE','TRUNCATE')";
  expect(result.slice(result.indexOf(originalSuffix))).toBe(oldWelcomeOwnerGuardBody.slice(oldWelcomeOwnerGuardBody.indexOf(originalSuffix)));
 });
 it('rejects invalid or same-identity bindings',()=>{
  expect(()=>renderWelcomeCrudCandidate({...binding,owner:'x";--'})).toThrow();
  expect(()=>renderWelcomeCrudCandidate({...binding,loginOid:3})).toThrow();
  expect(()=>renderWelcomeCrudCandidate({...binding,owner:'writer_login'})).toThrow();
 });
 it('calls no private capability function on the original maintenance path',()=>{
  const g=patchWelcomeOwnerGuardV220(oldWelcomeOwnerGuardBody,binding);
  expect(g).toContain("IF current_user='writer_owner' THEN\n   IF public.wcb_welcome_owner_cap_v220(TG_OP,OLD,NEW) THEN");
 });
 it('uses exact command identity replay before checking current target revision',()=>{
  const p=part('wcb_welcome_write_v220','END $write$;');
  expect(p.indexOf('SELECT * INTO prior')).toBeLessThan(p.indexOf('SELECT * INTO v_old'));
  expect(p).toContain('prior.command_text IS DISTINCT FROM p_command_text');
  expect(p).toContain("'kind','replayed'");
 });
 it('returns nullable and arbitrary valid stored attachment JSON',()=>{
  const p=part('wcb_welcome_read_v220','END $read$;');
  expect(p).toContain("IF w.attachments IS NULL THEN attachments:='null'::jsonb");
  expect(p).toContain('(w.attachments IS JSON VALUE)');
  expect(p).not.toContain('jsonb_typeof(attachments)');
 });
 it('supports smallint types, empty userid and no fixed attachment count limit',()=>{
  const p=part('wcb_welcome_write_v220','END $write$;');
  expect(p).toContain("(d->>'type')::bigint NOT BETWEEN -32768 AND 32767");
  expect(p).toContain("char_length(x#>>'{}') NOT BETWEEN 0 AND 64");
  expect(p).not.toMatch(/jsonb_array_length\(d->'attachments'\)\s*[><]/);
  expect(p).toContain("NOT IN ('array','object')");expect(p).toContain("octet_length(d->>'content')>3000");
  expect(p).toContain('public.wcb_welcome_php_truthy_v220');expect(p).not.toContain('octet_length(p_command_text)>');
 });
 it('hard delete is ordered and fenced with a permanent tombstone',()=>{
  const p=part('wcb_welcome_write_v220','END $write$;');
  expect(p.indexOf('INSERT INTO public.wcb_welcome_tombstone_v220')).toBeLessThan(p.indexOf('DELETE FROM public.work_welcome_relation'));
  expect(p.indexOf('DELETE FROM public.work_welcome_relation')).toBeLessThan(p.indexOf('DELETE FROM public.work_callback_welcome_owner'));
  expect(p.indexOf('DELETE FROM public.work_callback_welcome_owner')).toBeLessThan(p.indexOf('DELETE FROM public.work_welcome WHERE'));
  expect(p).toContain('DELETE FROM public.wcb_welcome_tx_cap_v220 WHERE txid=txid_current()');
 });
 it('closes immutable receipt and tombstone at commit and checks actual digest',()=>{
  expect(sql).toContain('welcome_receipt_close_v220 AFTER INSERT');expect(sql).toContain('welcome_tombstone_close_v220 AFTER INSERT');
  const p=part('wcb_welcome_close_v220','END $close$;');expect(p).toContain('public.wcb_welcome_digest_v0190(r.welcome_id)');expect(p).toContain('actual IS DISTINCT FROM desired');
 });
});
