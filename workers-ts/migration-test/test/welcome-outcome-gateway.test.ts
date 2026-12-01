import {beforeEach,describe,it,expect,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {PgDialect} from 'drizzle-orm/pg-core';
import {observeRecoveryCorp,readWelcomeOutcome} from '../../src/services/work/WelcomeOutcomeGateway';
const m=vi.hoisted(()=>({params:[] as unknown[],events:[] as string[],live:0,deny:0,evidence:null as unknown}));
vi.mock('@/lib/di',()=>({withTx:async(_c:unknown,fn:(tx:unknown)=>Promise<unknown>)=>{try{const r=await fn({execute:async(q:unknown)=>{const x=new PgDialect().sqlToQuery(q as never);if(x.sql.startsWith('SET LOCAL'))return [];m.params=x.params;return [{evidence:m.evidence??{version:1,kind:'unresolved',requestId:m.params[1],fingerprint:m.params[3],receipt:null,authorization:'HOLD'}}];}});m.events.push('commit');return r;}catch(e){m.events.push('rollback');throw e;}}}));
vi.mock('@/services/admin/AdminAuthorityWriteService',()=>({assertAdminAuthoritySession:()=>{},acquireAdminAuthorityWriteBarrier:async()=>{},loadAdminAuthorityLiveActor:async(_t:unknown,a:{id:number},permission:string)=>{m.events.push(permission);if(++m.live===m.deny)throw Error('revoked');return{id:a.id};}}));
vi.mock('@/migrations/adminAuthorityOperation',()=>({acquireAdminAuthorityMenuLock:async()=>{}}));
const id='01234567-89ab-4cde-8fab-0123456789ab',fp='c'.repeat(64);
const identity=(epoch:string)=>({get:(k:'adminId'|'socketAuthVersion'|'socketTokenExp')=>({adminId:7,socketAuthVersion:epoch,socketTokenExp:9999999999}[k])});
beforeEach(()=>{m.params=[];m.events=[];m.live=0;m.deny=0;m.evidence=null;});
describe('read-only welcome outcome gateway (synthetic tx)',()=>{
 it('reads only the current corp configuration key without invoking filter config',async()=>{const getValuesWithPresence=vi.fn(async(keys:string[])=>{expect(keys).toEqual(['wechat_work_corpid']);return{wechat_work_corpid:{exists:true,value:'corp'}};});expect(await observeRecoveryCorp({systemConfigDao:{getValuesWithPresence} as never})).toBe('corp');});
 it('binds current actor credential epoch and calls live manage twice',async()=>{const r=await readWelcomeOutcome(identity('pwd-epoch'),{} as never,'corp',id,fp);expect(r.kind).toBe('unresolved');const expected=createHash('sha256').update('welcome-actor-credential:v1\0'+'7\0'+'pwd-epoch').digest('hex');expect(m.params).toEqual(['corp',id,7,fp,expected]);expect(m.events).toEqual(['enterprise_wechat.manage','enterprise_wechat.manage','commit']);});
 it('never treats a mismatched key or malformed recorded receipt as success',async()=>{m.evidence={version:1,kind:'recorded',requestId:id,fingerprint:fp,receipt:{version:1,kind:'replayed',operation:'update',requestId:'bad',welcomeId:9,revision:2,ownerDigest:'a'.repeat(64),authorization:'HOLD'},authorization:'HOLD'};await expect(readWelcomeOutcome(identity('epoch'),{} as never,'corp',id,fp)).rejects.toThrow('welcome_outcome_invalid');expect(m.events.at(-1)).toBe('rollback');});
 it('propagates permission revocation after lookup and never returns a receipt',async()=>{m.deny=2;await expect(readWelcomeOutcome(identity('epoch'),{} as never,'corp',id,fp)).rejects.toThrow('revoked');expect(m.events.at(-1)).toBe('rollback');});
});
