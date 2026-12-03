import {beforeEach,describe,it,expect,vi} from 'vitest';
import {fixtureWelcomeScope,fixtureWelcomeLock} from './welcome-config-lock.fixture';
import {Hono} from 'hono';
import {PgDialect} from 'drizzle-orm/pg-core';
import {registerWelcomeCrudRoutes} from '../../src/controllers/api/v1/WelcomeCrudHttp';
import {writeWelcome,readWelcome} from '../../src/services/work/EnterpriseWechatWelcomeCrudGateway';
const m=vi.hoisted(()=>({denyAt:0,calls:0,events:[] as string[]}));
vi.mock('@/services/admin/AdminAuthorityWriteService',()=>({assertAdminAuthoritySession:()=>{},acquireAdminAuthorityWriteBarrier:async()=>{m.events.push('barrier');},loadAdminAuthorityLiveActor:async(_tx:unknown,a:{id:number},permission:string)=>{m.events.push(permission);if(++m.calls===m.denyAt)throw Error('permission');return{id:a.id};}}));
vi.mock('@/migrations/adminAuthorityOperation',()=>({acquireAdminAuthorityMenuLock:async()=>{m.events.push('menu');}}));
const key='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',key2='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',key3='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
/** Synthetic DB state exercises real HTTP, normalizer and fixed gateway only.
 * It does not execute or duplicate the SQL guard/catalog/transaction proof. */
function setup(filterString:(value:string)=>string=value=>value){let row:null|{data:unknown;revision:number}=null;const receipts=new Map<string,{text:string;wire:string;credential:string;value:Record<string,unknown>}>();const sqlCalls:string[]=[];
 const execute=async(q:unknown)=>{const v=new PgDialect().sqlToQuery(q as never);sqlCalls.push(v.sql);const locked=fixtureWelcomeLock(v.sql,'corpA');if(locked)return locked;if(v.sql==="SET LOCAL lock_timeout='1s'")return [];
  if(v.sql.includes('wcb_welcome_read_v220')){if(!row)throw Error('unavailable');return[{evidence:{version:1,kind:'welcome',welcomeId:27,revision:row.revision,ownerDigest:'a'.repeat(64),data:row.data,authorization:'HOLD'}}];}
  if(!v.sql.includes('wcb_welcome_write_v227'))throw Error('unexpected_sql');const text=v.params[0] as string,wire=v.params[1] as string,credential=v.params[2] as string,c=JSON.parse(text);expect(credential).toMatch(/^[0-9a-f]{64}$/);expect(c.actorId).toBe(7);expect(c.corpId).toBe('corpA');const old=receipts.get(c.requestId);if(old){if(old.text!==text||old.wire!==wire||old.credential!==credential)throw Error('conflict');return[{evidence:{...old.value,kind:'replayed'}}];}
  if(c.operation!=='create'&&(!row||row.revision!==c.expectedRevision))throw Error('revision');if(c.operation==='create'&&row)throw Error('duplicate_create');row=c.operation==='delete'?null:{data:c.data,revision:c.expectedRevision+1};const value={version:1,kind:'written',operation:c.operation,requestId:c.requestId,welcomeId:27,revision:c.expectedRevision+1,ownerDigest:'a'.repeat(64),authorization:'HOLD'};receipts.set(c.requestId,{text,wire,credential,value});return[{evidence:value}];};
 const container={db:{transaction:async(fn:(tx:unknown)=>Promise<unknown>)=>{const before=row?structuredClone(row):null,previous=new Map(receipts);try{return await fn({execute});}catch(e){row=before;receipts.clear();for(const [k,v]of previous)receipts.set(k,v);throw e;}}}};
 const app=new Hono();app.onError((e,c)=>c.json({error:e.message},400));registerWelcomeCrudRoutes(app as never,{adminAuth:async(c,next)=>{c.set('adminId',7);c.set('socketAuthVersion','a'.repeat(32));c.set('socketTokenExp',9999999999);c.set('container',container as never);await next();},resolveScope:()=>fixtureWelcomeScope('corpA'),writeWelcome:(c,co,scope,command)=>writeWelcome(c,co,scope,command,{compile:()=>({filterString})}),readWelcome});
 async function request(method:string,path='/work/welcome',data?:unknown,k=key,revision?:number){return app.request(path,{method,headers:{'Content-Type':'application/json','Idempotency-Key':k,'If-Welcome-Context':`"${'a'.repeat(64)}"`,...(revision?{'If-Match':`"${revision}"`}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});}
 async function requestRaw(body:string){return app.request('/work/welcome',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key,'If-Welcome-Context':`"${'a'.repeat(64)}"`},body});}
 return{request,requestRaw,sqlCalls,state:()=>row,receiptCount:()=>receipts.size,commands:()=>[...receipts.values()].map(r=>JSON.parse(r.text))};}
beforeEach(()=>{m.calls=0;m.denyAt=0;m.events=[];});
describe('real candidate HTTP → contract → gateway, synthetic auth and DB',()=>{
 it('creates, reads complete associative source, updates with a revision and deletes',async()=>{const a=setup(),body={type:1,content:'hello',attachments:{main:{msgtype:'future',payload:'x'}},userids:{first:'u',second:'u'},sort:3};const create=await a.request('POST',undefined,body);expect(create.status).toBe(200);expect(a.state()?.revision).toBe(1);const detail=await a.request('GET','/work/welcome/27');expect(detail.status).toBe(200);expect(detail.headers.get('ETag')).toBe('"1"');expect((await detail.json() as any).data.data).toEqual({...body,userids:['u','u']});expect((await a.request('PUT','/work/welcome/27',{...body,content:'updated'},key2,1)).status).toBe(200);expect(a.state()?.revision).toBe(2);expect((await a.request('DELETE','/work/welcome/27',undefined,key3,2)).status).toBe(200);expect(a.state()).toBeNull();expect(a.receiptCount()).toBe(3);});
 it('round-trips exempt fractional attachment data through the real HTTP and gateway with a nonidentity filter',async()=>{
  // Auth and transaction/database behavior here are synthetic, not native authorization or SQL evidence.
  const seen:string[]=[],a=setup(value=>{seen.push(value);return value.replaceAll('DROP:','');});
  const body={content:'DROP:hello',attachments:[{msgtype:'future',description:{amount:1.5,nested:[0.5,'DROP:inside']},ordinary:'DROP:outside'}]};
  const response=await a.request('POST',undefined,body);expect(response.status).toBe(200);expect(a.receiptCount()).toBe(1);
  const expected={type:0,content:'hello',attachments:[{msgtype:'future',description:{amount:1.5,nested:[0.5,'DROP:inside']},ordinary:'outside'}],userids:[],sort:0};
  expect(a.commands()[0].data).toEqual(expected);expect(seen).not.toContain('DROP:inside');expect(seen).toContain('DROP:outside');
  const detail=await a.request('GET','/work/welcome/27');expect(detail.status).toBe(200);expect((await detail.json() as any).data.data).toEqual(expected);
  const b=setup(value=>value.replaceAll('DROP:',''));
  const rejected=await b.request('POST',undefined,{content:'DROP:hello',attachments:[{msgtype:'future',description:1.5,ordinary:1.5}]});
  expect(rejected.status).toBe(400);expect(b.receiptCount()).toBe(0);expect(b.state()).toBeNull();expect(b.sqlCalls).toHaveLength(0);
 });
 it('reuses the exact stable header/command after a lost response and refuses key reuse with changed body',async()=>{const a=setup(),body={content:'hello'};await a.request('POST',undefined,body);const replay=await a.request('POST',undefined,body);expect(replay.status).toBe(200);expect((await replay.json() as any).data.kind).toBe('replayed');expect(a.receiptCount()).toBe(1);expect((await a.request('POST',undefined,{content:'changed'})).status).toBe(400);expect(a.receiptCount()).toBe(1);expect(a.state()?.revision).toBe(1);});
 it('the synthetic sidecar rejects different original bytes even when normalized JSON is identical',async()=>{const a=setup();expect((await a.requestRaw('{"content":"hello"}')).status).toBe(200);expect((await a.requestRaw('{ "content" : "hello" }')).status).toBe(400);expect(a.receiptCount()).toBe(1);});
 it('does not return success on final permission failure and uses the port rollback contract',async()=>{const a=setup();m.denyAt=2;const r=await a.request('POST',undefined,{content:'hello'});expect(r.status).toBe(400);expect(a.state()).toBeNull();expect(a.receiptCount()).toBe(0);expect(a.sqlCalls.filter(x=>x.includes('wcb_welcome_write_v227'))).toHaveLength(1);});
});
