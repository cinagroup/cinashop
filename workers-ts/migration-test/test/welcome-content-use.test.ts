import {describe,expect,it} from 'vitest';
import {renderWelcomeContentUseCandidate} from '../../src/migrations/workWelcomeContentUse';
const sql=renderWelcomeContentUseCandidate({owner:'content_owner',assetOrigin:'https://example.test'});
const part=(name:string,end:string)=>sql.split(`CREATE FUNCTION public.${name}`)[1]!.split(end)[0]!;
describe('existing owned welcome revision content use source contract',()=>{
 it('rejects invalid binding identifiers and noncanonical origins',()=>{
  for(const owner of ['', 'bad"x','é'])expect(()=>renderWelcomeContentUseCandidate({owner,assetOrigin:'https://example.test'})).toThrow();
  for(const assetOrigin of ['http://example.test','https://example.test/path',"https://example.test'--",'https://example.test:443']) expect(()=>renderWelcomeContentUseCandidate({owner:'x',assetOrigin})).toThrow();
 });
 it('rechecks owner revision corp and actual whole-row-and-relations 0190 digest',()=>{
  const p=part('wcb_welcome_content_pending_v219','END $pending$;');
  for(const x of ['own.revision IS DISTINCT FROM p_revision','own.corp_id COLLATE "C" IS DISTINCT FROM p_corp COLLATE "C"','public.wcb_welcome_digest_v0190(p_welcome)','w.delete_time IS NOT NULL'])expect(p).toContain(x);
 });
 it('does not create source until complete original attachment inventory is observed',()=>{
  const p=part('wcb_welcome_content_pending_v219','END $pending$;');
  expect(p.indexOf('INSERT INTO public.wcb_welcome_content_source_v219')).toBeGreaterThan(p.indexOf('END LOOP;'));
  expect(p).toContain("'reason','unsupported_source'");expect(p).toContain("IF typ='link' THEN CONTINUE");expect(p).toContain("'index',idx");expect(p).toContain("RAISE EXCEPTION 'welcome asset missing'");
 });
 it('binds canonical bundle to exact pending index order and same transaction',()=>{
  const p=part('wcb_welcome_content_capture_v219','END $capture$;');
  expect(p.indexOf('octet_length(p_bundle_text)>65536')).toBeLessThan(p.indexOf('IS JSON OBJECT WITH UNIQUE KEYS'));
  for(const x of ["it->'index' IS DISTINCT FROM pending->'items'->pos->'index'",'p_bundle_text IS DISTINCT FROM expected','src.transaction_id IS DISTINCT FROM txid_current()','old.bundle_text IS DISTINCT FROM p_bundle_text'])expect(p).toContain(x);
 });
 it('requires immutable bidirectional source bundle and complete grants',()=>{
  for(const x of ['wc_source_close AFTER INSERT','wc_bundle_close AFTER INSERT','wc_grant_close AFTER INSERT'])expect(sql).toContain(x);
  expect(sql.match(/DEFERRABLE INITIALLY DEFERRED FOR EACH ROW/g)).toHaveLength(3);
  const p=part('wcb_welcome_content_close_v219','END $close$;');
  for(const x of ['src.transaction_id IS DISTINCT FROM txid_current()',"meta->'attachmentId' IS DISTINCT FROM to_jsonb(g.attachment_id)",'b.bundle_text IS DISTINCT FROM expected'])expect(p).toContain(x);
 });
 it('routes inline to 218 and binds inherited winner to current observation and content',()=>{
  const p=part('wcb_channel_asset_content_authorization_v219','END $auth$;');
  for(const x of ['wcb_channel_asset_content_authorization_candidate_v218','wcb_channel_inherited_selection_candidate_v1','wcb_channel_asset_observe_candidate_v1',"sel->'selected'->'actualDigest' IS DISTINCT FROM to_jsonb(src.pin_digest)","obs->'objectKey' IS DISTINCT FROM to_jsonb(g.object_key)","x.v->'assetHash'=to_jsonb(g.asset_hash)"])expect(p).toContain(x);
 });
 it('does not write 0190 source or grant execute privileges',()=>{
  expect(sql).not.toMatch(/\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+public\.(?:work_welcome|work_welcome_relation|work_callback_welcome_owner)\b/i);
  expect(sql).not.toMatch(/\bGRANT\s+(EXECUTE|SELECT|INSERT)\b/i);
 });
});
