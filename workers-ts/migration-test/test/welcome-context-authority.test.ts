import {beforeEach,describe,expect,it,vi} from 'vitest';
import {PgDialect} from 'drizzle-orm/pg-core';
import {fixtureWelcomeLock} from './welcome-config-lock.fixture';
const state=vi.hoisted(()=>({calls:[] as string[],actorId:5,tx:{} as object,fail:false}));
vi.mock('@/lib/di',()=>({withTx:async(_c:unknown,f:(tx:object)=>Promise<unknown>)=>{state.calls.push('tx');return f(state.tx);}}));
vi.mock('@/services/admin/AdminAuthorityWriteService',()=>({
 assertAdminAuthoritySession:()=>{state.calls.push('session');if(state.fail)throw Error('expired');},
 acquireAdminAuthorityWriteBarrier:async(tx:object)=>{expect(tx).toBe(state.tx);state.calls.push('barrier');},
 loadAdminAuthorityLiveActor:async(tx:object,_actor:unknown,permission:string)=>{expect(tx).toBe(state.tx);expect(permission).toBe('enterprise_wechat.view');state.calls.push('live');return {id:state.actorId};},
}));
vi.mock('@/migrations/adminAuthorityOperation',()=>({acquireAdminAuthorityMenuLock:async(tx:object)=>{expect(tx).toBe(state.tx);state.calls.push('menu');}}));
import {observeWelcomeAssembly} from '../../src/services/work/WelcomeTrustedAssembly';
import {authorizeWelcomeContext} from '../../src/services/work/AuthorizeWelcomeContext';
const container={systemConfigDao:{getValuesWithPresence:async()=>({wechat_work_corpid:{exists:true,value:'corp_1'},param_filter_data:{exists:false,value:''},param_filter_type:{exists:false,value:''}})}};
const c={get:(key:'adminId'|'socketAuthVersion'|'socketTokenExp')=>({adminId:5,socketAuthVersion:'auth',socketTokenExp:900}[key])};
beforeEach(()=>{state.calls=[];state.fail=false;state.actorId=5;state.tx={execute:(q:unknown)=>fixtureWelcomeLock(new PgDialect().sqlToQuery(q as never).sql,'corp_1',state.calls)};});
describe('context permission source composition',()=>{
 it('checks same tx, live view twice and returns a HOLD context key with current observed actor and corp',async()=>{const scope=await observeWelcomeAssembly(container),r=await authorizeWelcomeContext(c,container as never,scope);expect(r).toEqual({version:2,kind:'welcome-context',scopeKey:scope.scopeKey,actorId:5,corpId:'corp_1',authorization:'HOLD'});expect(state.calls).toEqual(['session','tx','barrier','menu','live','config-lock','config-catalog','config-read','live','session']);});
 it('rejects a clone or changed live actor',async()=>{const scope=await observeWelcomeAssembly(container);await expect(authorizeWelcomeContext(c,container as never,{...scope})).rejects.toThrow();expect(state.calls).toEqual([]);state.actorId=6;await expect(authorizeWelcomeContext(c,container as never,scope)).rejects.toThrow();expect(state.calls).toEqual(['session','tx','barrier','menu','live']);});
 it('stops before transaction when session is invalid',async()=>{const scope=await observeWelcomeAssembly(container);state.fail=true;await expect(authorizeWelcomeContext(c,container as never,scope)).rejects.toThrow('expired');expect(state.calls).toEqual(['session']);});
});
