import { describe, expect, it } from 'vitest';
import { renderWelcomeReservationCandidate } from '../../src/migrations/workWelcomeReservation';

// These are source-contract checks only, not execution of PostgreSQL semantics.
const sql=renderWelcomeReservationCandidate('welcome_owner');
function body(name:string):string {
 const start=sql.indexOf(`CREATE FUNCTION public.${name}(`);
 const end=sql.indexOf('\nCREATE ',start+1);
 if(start<0)throw Error(`missing ${name}`);
 return sql.slice(start,end<0?sql.length:end);
}
describe('uninstalled welcome reservation SQL source contract',()=>{
 it('validates owner names and declares exactly six fixed functions',()=>{
  expect(()=>renderWelcomeReservationCandidate('owner";DROP TABLE x;--')).toThrow();
  expect(sql.match(/CREATE FUNCTION public\.wcb_welcome_[a-z_]+_v227\(/g)).toHaveLength(6);
 });
 it('provides a global UUID and per-corp/actor active slot independent of credential',()=>{
  expect(sql).toContain('request_id uuid PRIMARY KEY');
  expect(sql).toContain("ON public.wcb_welcome_reservation_v227(corp_id,actor_id) WHERE state IN ('reserved','committed')");
  expect(sql).toContain("NEW.state='reserved' OR (NEW.state='void'");
  expect(sql).toContain("TG_OP IN ('DELETE','TRUNCATE')");
 });
 it('takes fixed profile and common gates before reservation row locking in every RPC',()=>{
  for(const name of ['wcb_welcome_reserve_v227','wcb_welcome_discover_v227','wcb_welcome_settle_v227','wcb_welcome_write_v227']){
   const b=body(name);expect(b.indexOf('wcb_welcome_profile_v220()')).toBeGreaterThan(-1);
   expect(b.indexOf('wcb_welcome_gates_v220(')).toBeGreaterThan(b.indexOf('wcb_welcome_profile_v220()'));
   expect(b.indexOf('FOR UPDATE')).toBeGreaterThan(b.indexOf('wcb_welcome_gates_v220('));
  }
 });
 it('rejects unregistered historical evidence, same-key metadata conflicts and same-transaction use',()=>{
  const reserve=body('wcb_welcome_reserve_v227'),write=body('wcb_welcome_write_v227'),settle=body('wcb_welcome_settle_v227');
  expect(reserve).toContain('wcb_welcome_receipt_v220 WHERE request_id=k');expect(reserve).toContain('wcb_welcome_wire_v225 WHERE request_id=k');
  expect(reserve).toContain('ROW(s.corp_id,s.actor_id,s.credential_hash,s.fingerprint,s.operation,s.welcome_id,s.expected_revision) IS DISTINCT FROM');
  expect(reserve).toContain("s.state IN ('acknowledged','void')");expect(reserve).toContain('IF q.request_id IS NOT NULL THEN s:=q;END IF;');
  expect(write).toContain('s.reserved_txid=txid_current()');expect(settle).toContain('s.reserved_txid=txid_current()');
 });
 it('binds the logical wire and permits only correct written/replay states',()=>{
  const b=body('wcb_welcome_write_v227');
  expect(b).toContain("'cinashop.welcome.wire.v225'||chr(10)||p_wire_text");
  expect(b.indexOf('s.fingerprint')).toBeLessThan(b.indexOf('wcb_welcome_write_v225('));
  expect(b).toContain("s.state='reserved' AND r->>'kind'='written'");
  expect(b).toContain("s.state IN ('committed','acknowledged') AND r->>'kind'='replayed'");
 });
 it('voids only with no persisted evidence and acknowledges with the original credential',()=>{
  const b=body('wcb_welcome_settle_v227');
  expect(b).toContain("p_action='void' AND s.state='reserved'");expect(b).toContain('wcb_welcome_receipt_v220 WHERE request_id=k');expect(b).toContain('wcb_welcome_wire_v225 WHERE request_id=k');
  expect(b).toContain("p_action='ack' AND s.state='committed' AND s.credential_hash=p_credential");
 });
 it('actively fences a missing reference only for explicit void and binds all metadata',()=>{
  const b=body('wcb_welcome_settle_v227');
  expect(b).toContain("p_action<>'void' OR EXISTS");expect(b).toContain("v_rev,'void',transaction_timestamp(),txid_current(),txid_current(),p_credential");
  expect(b).toContain("ROW(s.corp_id,s.actor_id,s.fingerprint,s.operation,s.welcome_id,s.expected_revision) IS DISTINCT FROM");
  expect(sql).toContain('wcb_welcome_settle_v227(text,integer,text,text,text)');
 });
 it('requires deferred closure for new receipt, wire and reservation transitions',()=>{
  const b=body('wcb_welcome_reservation_close_v227');
  expect(b).toContain("s.state IN ('reserved','void')");expect(b).toContain('r.txid IS DISTINCT FROM s.committed_txid');expect(b).toContain('w.txid IS DISTINCT FROM s.committed_txid');expect(b).toContain('w.fingerprint COLLATE "C" IS DISTINCT FROM s.fingerprint');
  expect(sql.match(/DEFERRABLE INITIALLY DEFERRED/g)).toHaveLength(3);
 });
});
