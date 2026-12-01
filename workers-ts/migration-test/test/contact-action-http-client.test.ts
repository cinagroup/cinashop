import {beforeEach,describe,expect,it,vi} from 'vitest';
import {Hono} from 'hono';
import {PgDialect} from 'drizzle-orm/pg-core';
import {webcrypto} from 'node:crypto';
import type {Env,AppVariables} from '@/env';
import {registerObservedContactActionCandidate} from '../../src/controllers/api/v1/ContactActionObservedBinding';
import {observeContactActionScope} from '../../src/services/work/ContactActionReadGateway';
import {createContactActionDecisionClient,createContactActionTransport} from '../../../view/admin-ts/src/api/contactActionDecision';
import {sameActionPending,type ActionPending} from '../../../view/admin-ts/src/utils/contactActionIntent';
import type {ContactActionPendingStore} from '../../../view/admin-ts/src/utils/contactActionPendingStore';

// Exercises real browser protocol/transport -> registered Hono -> real gateway.
// Authority and SQL results are mocks: no SQL or native transaction is executed.
const m=vi.hoisted(()=>({events:[] as string[],reference:null as Record<string,unknown>|null,receipt:null as Record<string,unknown>|null,state:'',wire:'',normalized:null as Record<string,unknown>|null,writerCalls:0}));
vi.mock('@/lib/di',()=>({withTx:async(_c:unknown,fn:(tx:unknown)=>Promise<unknown>)=>{
 m.events.push('begin');try{const result=await fn({execute:async(query:unknown)=>{
  const q=new PgDialect().sqlToQuery(query as never);if(q.sql.startsWith('SET LOCAL'))return [];
  if(q.sql.includes('wcb_action_reserve_v231')){m.events.push('reserve');m.reference=JSON.parse(q.params[3] as string);m.state='reserved';return [{evidence:{version:1,kind:'action-reservation',reservation:{...m.reference,state:m.state},authorization:'HOLD'}}];}
  if(q.sql.includes('wcb_action_discover_v231'))return [{evidence:{version:1,kind:'action-reservation',reservation:['reserved','committed'].includes(m.state)?{...m.reference,state:m.state}:null,authorization:'HOLD'}}];
  if(q.sql.includes('wcb_action_decide_v231')){
   m.events.push('write');m.writerCalls++;const command=JSON.parse(q.params[0] as string),wire=JSON.parse(q.params[1] as string);m.wire=wire.body;m.normalized=command.normalized;
   if(!m.reference||m.state!=='reserved'||JSON.stringify(command.reference)!==JSON.stringify(m.reference))throw Error('unreserved');
   const p=m.reference;m.receipt={version:1,kind:'recorded',requestId:p.requestId,fingerprint:p.fingerprint,actionId:p.actionId,actionKey:p.actionKey,actionVersionBefore:p.actionVersion,actionVersionAfter:Number(p.actionVersion)+1,operation:p.operation,fromStatus:p.fromStatus,toStatus:'CLOSED',authorization:'HOLD'};m.state='committed';return [{evidence:m.receipt}];
  }
  if(q.sql.includes('wcb_action_outcome_v231'))return [{evidence:{version:1,kind:'action-outcome',requestId:q.params[3],fingerprint:q.params[4],receipt:m.receipt?{...m.receipt,kind:'replayed'}:null,authorization:'HOLD'}}];
  if(q.sql.includes('wcb_action_settle_v231')){m.state=q.params[4]==='ack'?'acknowledged':'void';return [{evidence:{version:1,kind:'action-reservation',reservation:{...m.reference,state:m.state},authorization:'HOLD'}}];}
  throw Error('unexpected RPC');
 }});m.events.push('commit');return result;}catch(e){m.events.push('rollback');throw e;}
}}));
vi.mock('@/services/admin/AdminAuthorityWriteService',()=>({assertAdminAuthoritySession:()=>{},acquireAdminAuthorityWriteBarrier:async()=>{},loadAdminAuthorityLiveActor:async(_tx:unknown,a:{id:number},permission:string)=>{m.events.push(permission);return{id:a.id};}}));
vi.mock('@/migrations/adminAuthorityOperation',()=>({acquireAdminAuthorityMenuLock:async()=>{}}));
const config={systemConfigDao:{getValuesWithPresence:async()=>({wechat_work_corpid:{exists:true,value:'corp'}})}};
async function fixture(){
 const router=new Hono<{Bindings:Env;Variables:AppVariables}>(),app=new Hono();
 registerObservedContactActionCandidate(router,async(c,next)=>{if(c.req.header('Authori-zation')!=='Bearer synthetic-token')return c.text('unauthorized',401);c.set('adminId',5);c.set('socketAuthVersion','epoch');c.set('socketTokenExp',4000000000);c.set('container',config as never);await next();});app.route('/adminapi',router);app.onError(()=>new Response('bad',{status:400}));
 let loseNextWrite=false,slot:ActionPending|null=null;const requests:string[]=[];
 const adapter={request:async(c:{method:string;url:string;headers:Record<string,string>;data?:string})=>{requests.push(c.method+' '+c.url);const response=await app.request('/adminapi'+c.url,{method:c.method,headers:c.headers,body:c.data});const data=await response.json();if(c.url.endsWith('/decision-v230')&&loseNextWrite){loseNextWrite=false;return{status:503,data:{status:503,msg:'lost after mock commit',data:null}};}return{status:response.status,data};}};
 const transport=createContactActionTransport(()=>0,adapter as never,()=> 'synthetic-token',()=>{});
 const store:ContactActionPendingStore={exclusive:fn=>fn(),load:async()=>slot,reserve:async p=>{if(slot)throw Error('occupied');slot=p;},assertMatch:async p=>{if(!slot||!sameActionPending(slot,p))throw Error('changed');},clearTerminal:async p=>{if(slot&&sameActionPending(slot,p))slot=null;return{remaining:slot};}};
 const scope=await observeContactActionScope(config),who={actorId:5,...scope};
 const client=createContactActionDecisionClient({store,transport,identity:()=>who,generation:()=>0,subtle:webcrypto.subtle as unknown as SubtleCrypto});
 const observation={corpId:'corp',actionId:9,actionKey:'b'.repeat(64),actionVersion:4,actionType:'AUTO_TAG',status:'UNKNOWN',attemptCount:1,dispatchCount:1,updateTime:5,leaseVersion:null,observedStateHash:'c'.repeat(64)};
 const body=' { "request_key":"01234567-89ab-4cde-8fab-0123456789ab", "operation":"CLOSE", "reason":"  对账后确认无需重复操作  ", "provider_reference":"secret-reference" } ';
 return{client,requests,body,observation,get slot(){return slot;},loseWrite:()=>{loseNextWrite=true;}};
}
beforeEach(()=>{m.events=[];m.reference=null;m.receipt=null;m.state='';m.wire='';m.normalized=null;m.writerCalls=0;});
describe('contact action HTTP/client assembly with mock database only',()=>{
 it('preserves original UTF-8 body through real transport/parser/gateway and commits reservation before write',async()=>{
  const f=await fixture();await f.client.discover();await f.client.prepare(f.observation,{body:f.body},'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');expect(m.writerCalls).toBe(0);
  await f.client.submit();expect(m.wire).toBe(f.body);expect(m.normalized?.reason).toBe('对账后确认无需重复操作');expect(m.normalized).not.toHaveProperty('providerReference');expect(JSON.stringify(f.slot)).not.toContain('secret-reference');
  const reserve=m.events.indexOf('reserve'),write=m.events.indexOf('write');expect(m.events.slice(reserve+1,write)).toContain('commit');expect(m.events.slice(reserve+1,write)).toContain('begin');
  await f.client.acknowledge();expect(f.slot).toBeNull();expect(m.state).toBe('acknowledged');expect(m.writerCalls).toBe(1);expect(f.requests).not.toContain('POST /work/contact_action/9/decision');
 });
 it('recovers a lost write response by immutable outcome without another writer call',async()=>{
  const f=await fixture();await f.client.discover();await f.client.prepare(f.observation,{body:f.body},'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');f.loseWrite();await expect(f.client.submit()).rejects.toThrow('contact_action_recovery_unavailable');expect(f.slot).not.toBeNull();expect(m.state).toBe('committed');
  await f.client.recover();expect(f.client.getState().phase).toBe('awaiting-ack');expect(f.client.getState().receipt?.kind).toBe('replayed');expect(m.writerCalls).toBe(1);await f.client.acknowledge();expect(f.slot).toBeNull();
 });
});
