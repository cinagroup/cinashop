import {describe,it,expect} from 'vitest';
import {PgDialect} from 'drizzle-orm/pg-core';
import {assertLockedWelcomeConfiguration,observeWelcomeAssembly,prepareObservedFilter,sameObservedConfiguration,type TrustedCompatibilityFilter} from '../../src/services/work/WelcomeTrustedAssembly';
const snapshot=()=>({wechat_work_corpid:{exists:true,value:'"corp_1"'},param_filter_data:{exists:true,value:'Zm9v'},param_filter_type:{exists:false,value:''}});
const container=(raw:unknown)=>({systemConfigDao:{getValuesWithPresence:async(names:string[])=>{expect(names).toEqual(['wechat_work_corpid','param_filter_data','param_filter_type']);return raw as ReturnType<typeof snapshot>;}}});
describe('trusted server configuration observation only',()=>{
 it('reads actual DAO keys and marks every observation HOLD',async()=>{const r=await observeWelcomeAssembly(container(snapshot()));expect(r).toEqual({kind:'observed',corpId:'corp_1',scopeKey:expect.stringMatching(/^[0-9a-f]{64}$/),filter:'not_commissioned',authorization:'HOLD',requiresTrustedTransactionVerification:true});});
 it('rejects missing, malformed or untrusted corp values',async()=>{const a=snapshot();a.wechat_work_corpid.exists=false;a.wechat_work_corpid.value='';await expect(observeWelcomeAssembly(container(a))).rejects.toThrow();const b=snapshot();b.wechat_work_corpid.value='corp with space';await expect(observeWelcomeAssembly(container(b))).rejects.toThrow();});
 it('rejects missing values and getters without executing them',async()=>{let invoked=false;const a=snapshot();Object.defineProperty(a.param_filter_data,'value',{enumerable:true,get(){invoked=true;return 'x';}});await expect(observeWelcomeAssembly(container(a))).rejects.toThrow();expect(invoked).toBe(false);const b=snapshot();delete (b as Partial<typeof b>).param_filter_type;await expect(observeWelcomeAssembly(container(b))).rejects.toThrow();});
 it('passes frozen original raw filter values and presence to a supplied engine',async()=>{const raw=snapshot(),r=await observeWelcomeAssembly(container(raw));raw.param_filter_data.value='mutated';let received='';const engine:TrustedCompatibilityFilter={compile(s){expect(Object.isFrozen(s)).toBe(true);expect(Object.isFrozen(s.data)).toBe(true);received=s.data.value;return {filterString:x=>x+'!'};}};const p=prepareObservedFilter(r,engine);expect(received).toBe('Zm9v');expect(p.filterString('hello')).toBe('hello!');expect(r.authorization).toBe('HOLD');});
 it('refuses forged observation and engine output',async()=>{const r=await observeWelcomeAssembly(container(snapshot()));const bad:TrustedCompatibilityFilter={compile:()=>({filterString:()=>4 as unknown as string})};expect(()=>prepareObservedFilter({...r},bad)).toThrow();expect(()=>prepareObservedFilter(r,bad).filterString('x')).toThrow();});
 it('detects changes in raw config and presence, without claiming a lock',async()=>{const a=await observeWelcomeAssembly(container(snapshot())),b=await observeWelcomeAssembly(container(snapshot()));expect(sameObservedConfiguration(a,b)).toBe(true);expect(a.scopeKey).toBe(b.scopeKey);const changed=snapshot();changed.param_filter_type={exists:true,value:''};const c=await observeWelcomeAssembly(container(changed));expect(sameObservedConfiguration(a,c)).toBe(false);expect(a.scopeKey).not.toBe(c.scopeKey);expect(()=>sameObservedConfiguration(a,{...b})).toThrow();});
 it('propagates DAO failures without treating them as empty config',async()=>{await expect(observeWelcomeAssembly({systemConfigDao:{getValuesWithPresence:async()=>{throw Error('storage');}}})).rejects.toThrow('storage');});
});

describe('transaction-bound welcome configuration',()=>{
 const corp = {name:'wechat_work_corpid',store:0,value:'"corp_1"'};
 const data = {name:'param_filter_data',store:0,value:'Zm9v'};
 const mode = {name:'param_filter_type',store:0,value:''};
 function transaction(rows:unknown[]) {
  const queries:string[]=[];
  const tx={execute:async(query:unknown)=>{
   const sql=new PgDialect().sqlToQuery(query as never).sql;
   queries.push(sql);
   if(sql.startsWith('LOCK TABLE'))return [];
   if(sql.includes('pg_catalog.pg_class'))return [{safe:true}];
   return rows;
  }};
  return {tx:tx as never,queries};
 }
 it('compares exact raw values and treats an absent filter type as distinct from an empty type',async()=>{
  const observed=await observeWelcomeAssembly(container(snapshot()));
  const {tx,queries}=transaction([data,corp]);
  await assertLockedWelcomeConfiguration(tx,observed);
  expect(queries[0]).toBe('LOCK TABLE ONLY public.system_config IN SHARE MODE NOWAIT');
  expect(queries[1]).toContain("current_setting('transaction_isolation')='read committed'");
  expect(queries[2]).toContain('FROM ONLY public.system_config');
  expect(queries[2]).toContain('LIMIT 4');
  await expect(assertLockedWelcomeConfiguration(transaction([corp,data,mode]).tx,observed)).rejects.toThrow();
 });
 it.each([
  {reason:'duplicate platform key',rows:[corp,corp,data]},
  {reason:'non-platform key',rows:[corp,{...data,store:1}]},
  {reason:'different raw corp with equivalent normalization',rows:[{...corp,value:'corp_1'},data]},
  {reason:'changed filter bytes',rows:[corp,{...data,value:'zm9v'}]},
  {reason:'missing observed filter',rows:[corp]},
  {reason:'unbounded value',rows:[corp,{...data,value:null}]},
  {reason:'unexpected fourth row',rows:[corp,data,mode,mode]},
 ])('refuses $reason',async({rows})=>{
  const observed=await observeWelcomeAssembly(container(snapshot()));
  await expect(assertLockedWelcomeConfiguration(transaction(rows).tx,observed)).rejects.toThrow('welcome_config_observation_invalid');
 });
 it('rejects a copied observation before touching the database',async()=>{
  const observed=await observeWelcomeAssembly(container(snapshot())),{tx,queries}=transaction([corp,data]);
  await expect(assertLockedWelcomeConfiguration(tx,{...observed})).rejects.toThrow();
  expect(queries).toEqual([]);
 });
});
