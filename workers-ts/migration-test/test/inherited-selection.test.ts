import {describe,it,expect,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {PgDialect} from 'drizzle-orm/pg-core';
import {renderInheritedSelectionCandidate} from '../../src/migrations/workCallbackInheritedSelection';
import {readInheritedWelcomeSelection} from '../../src/services/work/EnterpriseWechatInheritedSelection';
const id='33333333-3333-4333-8333-333333333333';
const binding={database:'testdb',databaseOid:123,worker:'worker',workerOid:124,owner:'owner',ownerOid:125};
const base={version:1,holdId:id,corpId:'corpA',eventId:42,authorization:'HOLD',requiresTrustedTransactionVerification:true};
const c={id:1,type:1,sort:9,createTime:100,memberMatch:true,caseVariant:false,ownerCorp:'corpA',ownerRevision:1,ownerDigest:'a'.repeat(64),actualDigest:'a'.repeat(64)};
const d={...c,id:2,type:0,sort:99,memberMatch:false};
const selected={...c,content:'hello',attachmentsText:'[]'};
function fixture(branch:'member'|'default'|'none',inventory:typeof c[],winner:typeof selected|null){
 const authorHash='b'.repeat(64),memberUserId='user1';const full=inventory.map(x=>({...x,content:winner && x.id===winner.id?winner.content:'default',attachmentsText:winner && x.id===winner.id?winner.attachmentsText:'[]',oversize:false}));
 const rawWinner=winner?{...winner,oversize:false}:null;
 const snapshotText=JSON.stringify({version:1,origin:'inherited',holdId:id,corpId:'corpA',eventId:42,memberUserId,authorHash,branch,inventory:full,selected:rawWinner});
 return {...base,kind:'observed',origin:'inherited',sourceSnapshotHash:createHash('sha256').update(snapshotText).digest('hex'),snapshotText,authorHash,memberUserId,branch,inventory,selected:winner};
}
const observed=fixture('member',[c,d],selected);
function fake(rows:unknown){const calls:{sql:string;params:unknown[]}[]=[];return {calls,tx:{async execute(q:unknown){calls.push(new PgDialect().sqlToQuery(q as never));return rows as never;}}};}
describe('offline SQL source contract',()=>{
 it('uses fixed uuid, full bounded global inventory, ownership/pin and no implicit id tie break',()=>{const s=renderInheritedSelectionCandidate(binding);for(const x of ['wcb_channel_hold_read_candidate_v1','work_callback_welcome_owner','LEFT JOIN','wcb_welcome_digest_v0190','LIMIT 257',"'reason','candidate_unproven'","'reason','rank_tie'",'top_count<>1',"h.member_user_id='0'","'branch',branch","'authorization','HOLD'"])expect(s).toContain(x);expect(s).not.toMatch(/GRANT\s+EXECUTE/i);});
 it('rejects injected or identical bindings',()=>{expect(()=>renderInheritedSelectionCandidate({...binding,database:'bad;drop'})).toThrow();expect(()=>renderInheritedSelectionCandidate({...binding,owner:'worker'})).toThrow();});
});
describe('selection decoder with fake rows',()=>{
 it('binds uuid, preserves member priority and freezes a source observation',async()=>{const f=fake([{evidence:observed}]);const got=await readInheritedWelcomeSelection(f.tx as never,id);expect(got).toEqual(observed);expect(Object.isFrozen(got)).toBe(true);if(got.kind!=='observed')throw Error('fixture');expect(Object.isFrozen(got.inventory)).toBe(true);expect(Object.isFrozen(got.selected)).toBe(true);expect(f.calls).toHaveLength(1);expect(f.calls[0]!.params).toEqual([id]);});
 it('accepts default and empty inventories without inventing a welcome row',async()=>{const defaults=fixture('default',[d],{...d,content:null,attachmentsText:null} as never);expect((await readInheritedWelcomeSelection(fake([{evidence:defaults}]).tx as never,id)).kind).toBe('observed');const none=fixture('none',[],null);expect((await readInheritedWelcomeSelection(fake([{evidence:none}]).tx as never,id)).kind).toBe('observed');});
 it.each(['source_held','not_inherited','member_unavailable','inventory_limit','candidate_unproven','rank_tie','selected_size'])('preserves unavailable %s',async reason=>{expect(await readInheritedWelcomeSelection(fake([{evidence:{...base,kind:'unavailable',reason}}]).tx as never,id)).toMatchObject({reason,authorization:'HOLD'});});
 it('rejects forged priority, ties, ownership and mutated selected metadata',async()=>{const bad=[{...observed,selected:{...d,content:'x',attachmentsText:'[]'}},{...observed,inventory:[c,{...c,id:2}],selected},{...observed,inventory:[{...c,ownerCorp:'other'}],selected},{...observed,selected:{...selected,sort:20}},{...observed,inventory:[{...c,actualDigest:'f'.repeat(64)}],selected},{...observed,memberUserId:'0'},{...observed,authorization:'ALLOW'},{...observed,sourceSnapshotHash:'0'.repeat(64)},{...observed,snapshotText:observed.snapshotText+' '}];for(const evidence of bad)await expect(readInheritedWelcomeSelection(fake([{evidence}]).tx as never,id)).rejects.toThrow();});
 it('rejects malformed result containers, getters and propagates transaction errors',async()=>{for(const rows of [[],[{}],[{evidence:undefined}],[{evidence:observed},{evidence:observed}]])await expect(readInheritedWelcomeSelection(fake(rows).tx as never,id)).rejects.toThrow();const get=vi.fn(()=>id),v={...observed};Object.defineProperty(v,'holdId',{enumerable:true,get});await expect(readInheritedWelcomeSelection(fake([{evidence:v}]).tx as never,id)).rejects.toThrow();expect(get).not.toHaveBeenCalled();const execute=vi.fn(async()=>{throw Error('db');});await expect(readInheritedWelcomeSelection({execute} as never,id)).rejects.toThrow('db');expect(execute).toHaveBeenCalledTimes(1);});
});
