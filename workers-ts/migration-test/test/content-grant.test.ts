import {describe,expect,it} from 'vitest';
import {renderContentGrantCandidate} from '../../src/migrations/workCallbackContentGrant';
const sql = renderContentGrantCandidate({owner:'content_owner',assetOrigin:'https://example.test'});
const body=(name:string,next:string) => sql.split(`CREATE FUNCTION public.${name}`)[1]!.split(next)[0]!;
describe('content grant renderer contract (no SQL execution)',()=>{
 it('rejects untrusted owner and URL interpolation',()=>{
  for(const owner of ['x";select','', 'é'])expect(()=>renderContentGrantCandidate({owner,assetOrigin:'https://example.test'})).toThrow();
  for(const assetOrigin of ['http://example.test', 'https://example.test/path', "https://example.test'--", 'https://example.test:443']) expect(()=>renderContentGrantCandidate({owner:'x',assetOrigin})).toThrow();
 });
 it('requires same accepted transaction and exact full grant count',()=>{
  const b=body('wcb_channel_content_pending_candidate_v1','END $pending$;');
  expect(b).toContain('r.transaction_id IS DISTINCT FROM txid_current()');
  expect(b).toContain('wcl_accept_evidence_check_v1(p_operation_id)');
  expect(b).toContain('WHERE operation_id=p_operation_id)<>cnt');
  expect(b).toContain('2147483647');
  expect(b).toContain("'reason','unsupported_source'");
 });
 it('bounds before parsing and binds original complete ordered index set',()=>{
  const b=body('wcb_channel_content_capture_candidate_v1','END $capture$;');
  expect(b.indexOf('octet_length(p_bundle_text)>65536')).toBeLessThan(b.indexOf('IS JSON OBJECT WITH UNIQUE KEYS'));
  expect(b).toContain("it->'index' IS DISTINCT FROM exp->pos->'index'");
  expect(b).toContain('p_bundle_text IS DISTINCT FROM expected');
  expect(b).toContain('old.bundle_text IS DISTINCT FROM p_bundle_text');
 });
 it('closes immutable bundle and grants both ways at commit',()=>{
  expect(sql).toContain('content_bundle_close AFTER INSERT');expect(sql).toContain('content_grant_close AFTER INSERT');
  expect(sql.match(/DEFERRABLE INITIALLY DEFERRED FOR EACH ROW/g)).toHaveLength(2);
  const b=body('wcb_content_close_v218','END $close$;');
  expect(b).toContain('b.bundle_text IS DISTINCT FROM expected');
  expect(b).toContain('g.transaction_id IS DISTINCT FROM txid_current()');
  expect(b).toContain('ROW(a.corp_id,a.channel_id,a.actor_id');
 });
 it('authorization binds metadata, source identity and the content hash',()=>{
  const b=body('wcb_channel_asset_content_authorization_candidate_v218','END $auth$;');
  expect(b).toContain('wcb_channel_asset_authorization_candidate_v1');
  expect(b).toContain("a->'sourceSnapshotHash' IS DISTINCT FROM to_jsonb(g.author_hash)");
  expect(b).toContain("x.v->'assetHash'=to_jsonb(g.asset_hash)");
 });
 it('proof binds request hash and source hash and resamples expiry',()=>{
  const b=body('wcb_channel_media_content_proof_candidate_v218','END $proof$;');
  expect(b).toContain("req.asset_hash IS DISTINCT FROM auth->>'assetHash'");
  expect(b).toContain("req.source->'assetHash' IS DISTINCT FROM auth->'assetHash'");
  expect(b).toContain('clock_timestamp()');expect(b).toContain("(x.v->>'expiresAt')::bigint<=n");
 });
 it('publishes no permission or dispatch action',()=>{
  expect(sql).toContain('REVOKE ALL ON');expect(sql).not.toMatch(/\bGRANT\s+(EXECUTE|SELECT|INSERT)\b/i);
  expect(sql).not.toMatch(/\b(pg_notify|http_post)\b/i);
 });
});
