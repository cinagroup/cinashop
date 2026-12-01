import {describe,it,expect,vi} from 'vitest';
import {PgDialect} from 'drizzle-orm/pg-core';
import {createMediaLedgerTransactions} from '../../src/services/work/EnterpriseWechatMediaLedgerTransactions';
import {renderMediaLedgerCandidate} from '../../src/migrations/workCallbackMediaLedger';
const hold='5f1c15a1-ef82-4614-9ce0-1d40f188e295',request='4060a41f-e0e6-4c12-9931-0926727d9a59',markId='07779767-0482-4399-a16b-0b436d8d77bb',h='a'.repeat(64),assetHash='b'.repeat(64),generation='c'.repeat(64);
const observation={holdId:hold,corpId:'corp',eventId:12,authorHash:h,origin:'inline' as const,sourceSnapshotHash:h,attachmentIndex:0,attachmentKind:'image' as const,sourceRef:'/api/assets/45',attachmentId:45};
const ready={kind:'ready',requestId:request,holdId:hold,eventId:12,corpId:'corp',origin:'inline',sourceSnapshotHash:h,authorHash:h,attachmentIndex:0,attachmentKind:'image',sourceRef:'/api/assets/45',assetId:'45',assetHash,credentialGeneration:generation};
function harness(evidence:unknown){
 let committed=false;const queries:{sql:string;params:unknown[]}[]=[];const dialect=new PgDialect();
 const run=async<T>(f:(tx:never)=>Promise<T>)=>{const value=await f({execute:async(query:never)=>{queries.push(dialect.sqlToQuery(query));return [{evidence}];}} as never);committed=true;return value;};
 return {run,queries,committed:()=>committed};
}
describe('transaction-bound fixed media ledger adapter',()=>{
 it('resolves server source first and compiles parameterized 3-argument prepare',async()=>{const t=harness(ready),asset=vi.fn(async()=>({assetHash,observation}));const port=createMediaLedgerTransactions(t.run,asset);expect(await port.prepare(hold,0)).toEqual(ready);expect(t.committed()).toBe(true);expect(t.queries[0].params).toEqual([hold,0,assetHash]);expect(t.queries[0].sql).toContain('wcb_media_prepare_candidate_v1');});
 it('rolls back on changed source, before prepared request can commit',async()=>{const t=harness({...ready,sourceRef:'/api/assets/46'});const port=createMediaLedgerTransactions(t.run,async()=>({assetHash,observation}));await expect(port.prepare(hold,0)).rejects.toThrow();expect(t.committed()).toBe(false);});
 it('rejects malformed credential in callback before commit',async()=>{const t=harness({...ready,credentialGeneration:'bad'});const port=createMediaLedgerTransactions(t.run,async()=>({assetHash,observation}));await expect(port.prepare(hold,0)).rejects.toThrow();expect(t.committed()).toBe(false);});
 it('no asset authority means hold without opening a transaction',async()=>{const t=harness(ready);const port=createMediaLedgerTransactions(t.run,async()=>undefined);expect(await port.prepare(hold,0)).toEqual({kind:'hold',holdId:hold,attachmentIndex:0});expect(t.queries).toHaveLength(0);});
 it('does not evaluate source getter or nested toJSON when marking',async()=>{const t=harness({kind:'marked',requestId:request,markId});const port=createMediaLedgerTransactions(t.run,async()=>({assetHash,observation}));const get=vi.fn();const bad=Object.defineProperty({...ready},'assetId',{enumerable:true,get});await expect(port.mark(bad as never,assetHash)).rejects.toThrow();expect(get).not.toHaveBeenCalled();expect(t.queries).toHaveLength(0);});
 it('rejects a malformed server observation before any SQL',async()=>{const t=harness(ready),port=createMediaLedgerTransactions(t.run,async()=>({assetHash,observation:{...observation,corpId:'bad scope'}}));await expect(port.prepare(hold,0)).rejects.toThrow();expect(t.queries).toHaveLength(0);});
});
describe('offline SQL source contract, not PostgreSQL execution',()=>{
 const text=renderMediaLedgerCandidate({database:'testdb',databaseOid:11,worker:'mediaworker',workerOid:12,owner:'mediaowner',ownerOid:13});
 it('permits one immutable request per hold/index across keys and single mark',()=>{expect(text).toContain('UNIQUE(hold_id,attachment_index)');expect(text).toContain('r.request_txid=txid_current()');expect(text).toContain('mk.mark_txid=txid_current()');expect(text).toContain('media already marked or mismatch');});
 it('retains exact historical ACK or UNKNOWN and gates observation on current source and full count',()=>{expect(text).toContain('prior.outcome_text IS DISTINCT FROM p_outcome');expect(text).toContain("o.state IS DISTINCT FROM 'ACK'");expect(text).toContain('v_count=expected_count');expect(text).toContain('o.expires_at<=n');expect(text).toContain("(x.v->>'expiresAt')::bigint<=n");expect(text).not.toMatch(/GRANT\s+(?:EXECUTE|SELECT|INSERT)/u);});
});
