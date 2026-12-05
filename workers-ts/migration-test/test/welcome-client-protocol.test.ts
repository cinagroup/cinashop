import {describe,it,expect,vi} from 'vitest';
import {pendingMemory,pendingMemoryControl,withReservation} from './welcome-pending-memory.fixture';
import {createWelcomeCrudClient,type WelcomeWireRequest,type WelcomeWireResponse} from '../../../view/admin-ts/src/utils/welcomeCrudProtocol';
const key='01234567-89ab-4cde-8fab-0123456789ab',scope='a'.repeat(64),digest='b'.repeat(64);
const form=()=>({type:1,content:'hello',attachments:[{msgtype:'image',image:{pic_url:'https://example.invalid/a'}}],userids:['u1','u1'],sort:0});
const response=(data:unknown,headers:Record<string,string>={}):WelcomeWireResponse=>({httpStatus:200,headers,body:{status:200,msg:'ok',data}});
const context=()=>response({version:2,kind:'welcome-context',scopeKey:scope,actorId:4,corpId:'corp',authorization:'HOLD'});
const detail=(revision=3,attachments:unknown=null)=>response({version:1,kind:'welcome',welcomeId:7,revision,ownerDigest:digest,data:{type:1,content:null,attachments,userids:['u1','u1'],sort:0},authorization:'HOLD'},{etag:`"${revision}"`});
const receipt=(operation='create',revision=1,id=9)=>response({version:1,kind:'written',operation,requestId:key,welcomeId:id,revision,ownerDigest:digest,authorization:'HOLD'});
function fixture(){let session:object|null={};const store=pendingMemory();const calls:{wire:WelcomeWireRequest;session:object}[]=[];const queue:(WelcomeWireResponse|Error|Promise<WelcomeWireResponse>)[]=[];const client=createWelcomeCrudClient({currentSession:()=>session,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',pendingStore:store,fingerprint:async()=> 'c'.repeat(64),request:withReservation(async(wire,captured)=>{if(wire.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});calls.push({wire,session:captured});const next=queue.shift();if(next instanceof Error)throw next;if(!next)throw Error('undefined transport result');return await next;},store)});return{client,calls,queue,changeSession:(value:object|null)=>{session=value;}};}
describe('immutable bound welcome client protocol',()=>{
 it('rejects direct prepare after discovery fails, without generating a key or sending a mutation, and can later reconnect',async()=>{
  const session={},store=pendingMemory(),newKey=vi.fn(()=>key),requests:string[]=[];let failDiscovery=true;
  const base=withReservation(async w=>{requests.push(w.path);if(w.path==='/work/welcome/context')return context();throw Error('unexpected request');},store);
  const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:store,newRequestId:newKey,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request:async(w,s)=>{if(w.path==='/work/welcome/reservation'&&w.method==='GET'&&failDiscovery)throw Error('discovery unavailable');return base(w,s);}});
  await expect(client.loadContext()).rejects.toThrow('welcome_context_unavailable');expect(client.state().phase).toBe('idle');
  expect(()=>client.prepareCreate(form())).toThrow('welcome_context_required');expect(newKey).not.toHaveBeenCalled();await expect(client.loadDetail(7)).rejects.toThrow('welcome_context_required');expect(requests).toEqual(['/work/welcome/context']);
  failDiscovery=false;await client.loadContext();expect(client.state().phase).toBe('ready');client.prepareCreate(form());expect(newKey).toHaveBeenCalledOnce();expect(client.state().phase).toBe('prepared');
 });
 it('discovery session replacement revokes direct preparation and never creates an intent',async()=>{
  const one={},two={},store=pendingMemory(),newKey=vi.fn(()=>key);let active=one,release!:(r:WelcomeWireResponse)=>void,started!:()=>void;const waiting=new Promise<void>(resolve=>{started=resolve;});
  const client=createWelcomeCrudClient({currentSession:()=>active,pendingStore:store,newRequestId:newKey,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request:async w=>{if(w.path==='/work/welcome/context')return context();if(w.path==='/work/welcome/reservation'){started();return new Promise(resolve=>{release=resolve;});}throw Error('unexpected request');}});
  const loading=client.loadContext();await waiting;active=two;release(response({version:1,kind:'welcome-reservation',reservation:null,authorization:'HOLD'}));await expect(loading).rejects.toThrow('welcome_session_changed');expect(client.state().phase).toBe('invalidated');expect(()=>client.prepareCreate(form())).toThrow();expect(newKey).not.toHaveBeenCalled();expect(await store.load()).toBeNull();
 });
 it('preserves same-session confirmed receipt when a later discovery fails, but not across session replacement',async()=>{
  const one={},two={},store=pendingMemory();let active=one,failDiscovery=false;const base=withReservation(async w=>{if(w.path==='/work/welcome/context')return context();if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome'&&w.method==='POST')return receipt();throw Error('unexpected request');},store);
  const client=createWelcomeCrudClient({currentSession:()=>active,pendingStore:store,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request:async(w,s)=>{if(w.path==='/work/welcome/reservation'&&w.method==='GET'&&failDiscovery)throw Error('discovery unavailable');return base(w,s);}});
  await client.loadContext();client.prepareCreate(form());await client.submit();await client.acknowledgeReceipt();expect(client.state().receipt?.requestId).toBe(key);
  failDiscovery=true;await expect(client.loadContext()).rejects.toThrow('welcome_context_unavailable');expect(client.state().receipt?.requestId).toBe(key);expect(()=>client.prepareCreate(form())).toThrow('welcome_context_required');
  active=two;await expect(client.loadContext()).rejects.toThrow();expect(client.state().receipt).toBeNull();expect(()=>client.prepareCreate(form())).toThrow('welcome_context_required');
 });
 it.each([{actorId:5},{corpId:'other'},{scopeKey:'d'.repeat(64)},null])('does not restore a receipt when context changes or is unavailable: %j',async changedContext=>{
  const session={},store=pendingMemory();let changed=false;const base=withReservation(async w=>{if(w.path==='/work/welcome/context'){if(changed&&changedContext===null)throw Error('context unavailable');return response({version:2,kind:'welcome-context',scopeKey:scope,actorId:4,corpId:'corp',authorization:'HOLD',...(changed?changedContext??{}:{})});}if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome'&&w.method==='POST')return receipt();throw Error('unexpected request');},store);
  const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:store,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request:async(w,s)=>{if(changed&&w.path==='/work/welcome/reservation'&&w.method==='GET')throw Error('discovery unavailable');return base(w,s);}});
  await client.loadContext();client.prepareCreate(form());await client.submit();await client.acknowledgeReceipt();expect(client.state().receipt?.requestId).toBe(key);
  changed=true;await expect(client.loadContext()).rejects.toThrow();expect(client.state().receipt).toBeNull();expect(()=>client.prepareCreate(form())).toThrow('welcome_context_required');
 });
 it('does not generate a second key while prepared, uncertain or awaiting explicit receipt acknowledgment',async()=>{
  const f=fixture();f.queue.push(context(),new Error('lost'),receipt());await f.client.loadContext();f.client.prepareCreate(form());expect(()=>f.client.prepareCreate(form())).toThrow('welcome_intent_prepared');
  await expect(f.client.submit()).rejects.toThrow();expect(()=>f.client.prepareCreate(form())).toThrow('welcome_outcome_unresolved');await f.client.retry();expect(f.client.state().phase).toBe('awaiting-ack');expect(()=>f.client.prepareCreate(form())).toThrow('welcome_outcome_unresolved');expect(f.calls.filter(c=>c.wire.method==='POST')).toHaveLength(2);
 });
 it('preserves the original reference after recovery failure and continues to forbid a new key',async()=>{
  const session={},store=pendingMemory(),newKey=vi.fn(()=>key);const request=withReservation(async w=>{if(w.path==='/work/welcome/context')return context();if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});throw Error('unavailable');},store);
  const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:store,newRequestId:newKey,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request});
  await client.loadContext();client.prepareCreate(form());await expect(client.submit()).rejects.toThrow();const saved=await store.load();expect(saved?.requestId).toBe(key);await expect(client.recover()).rejects.toThrow();expect(await store.load()).toEqual(saved);expect(client.state().phase).toBe('uncertain');expect(()=>client.prepareCreate(form())).toThrow('welcome_outcome_unresolved');expect(newKey).toHaveBeenCalledOnce();
 });
 it('allows a fresh detail and new intent after explicit acknowledgment of the prior receipt',async()=>{
  const session={},store=pendingMemory(),keys=[key,'22222222-2222-4222-8222-222222222222'];const request=withReservation(async w=>{if(w.path==='/work/welcome/context')return context();if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome'&&w.method==='POST')return receipt();if(w.path==='/work/welcome/7'&&w.method==='GET')return detail();throw Error('unexpected request');},store);
  const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:store,newRequestId:()=>keys.shift()!,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request});
  await client.loadContext();client.prepareCreate(form());await client.submit();await client.acknowledgeReceipt();expect(client.state().phase).toBe('committed');await client.loadDetail(7);expect(client.state().phase).toBe('ready');expect(client.state().receipt?.requestId).toBe(key);client.prepareUpdate(form());expect(client.state()).toMatchObject({phase:'prepared',pending:{requestId:'22222222-2222-4222-8222-222222222222'}});
 });
 it('reconnects after a fresh-client recovered receipt is acknowledged and reads under the new scope',async()=>{
  const session={}, control=pendingMemoryControl(),calls:WelcomeWireRequest[]=[];let nextScope=scope;
  const request=withReservation(async w=>{calls.push(w);if(w.path==='/work/welcome/context')return response({version:2,kind:'welcome-context',scopeKey:nextScope,actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome'&&w.method==='POST')return receipt('create',1,7);if(w.path==='/work/welcome/7'&&w.method==='GET')return detail();throw Error('unexpected request');},control.store);
  const make=()=>createWelcomeCrudClient({currentSession:()=>session,pendingStore:control.store,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request});
  const first=make();await first.loadContext();first.prepareCreate(form());await first.submit();
  const fresh=make();expect((await fresh.recover())?.requestId).toBe(key);await fresh.acknowledgeReceipt();expect(fresh.state().phase).toBe('committed');
  nextScope='d'.repeat(64);const current=await fresh.readReceiptDetail();expect(current.welcomeId).toBe(7);expect(fresh.state().receipt?.requestId).toBe(key);
  expect(calls.filter(x=>x.path==='/work/welcome/7').at(-1)?.headers).toEqual({'If-Welcome-Context':`"${nextScope}"`});
 });
 it.each([{actorId:5,corpId:'corp'},{actorId:4,corpId:'other'}])('rejects receipt readback after current identity changes: %j',async changed=>{
  const session={},store=pendingMemory(),calls:WelcomeWireRequest[]=[];let switchIdentity=false;
  const request=withReservation(async w=>{calls.push(w);if(w.path==='/work/welcome/context')return response({version:2,kind:'welcome-context',scopeKey:scope,...(switchIdentity?changed:{actorId:4,corpId:'corp'}),authorization:'HOLD'});if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome'&&w.method==='POST')return receipt('create',1,7);throw Error('unexpected request');},store);
  const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:store,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request});
  await client.loadContext();client.prepareCreate(form());await client.submit();await client.acknowledgeReceipt();switchIdentity=true;
  await expect(client.readReceiptDetail()).rejects.toThrow('welcome_identity_mismatch');expect(client.state()).toMatchObject({phase:'invalidated',receipt:null,detail:null});expect(calls.some(x=>x.path==='/work/welcome/7')).toBe(false);
 });
 it('keeps a newly discovered local Q unresolved instead of reading or dropping it',async()=>{
  const session={},control=pendingMemoryControl(),calls:WelcomeWireRequest[]=[];
  const request=withReservation(async w=>{calls.push(w);if(w.path==='/work/welcome/context')return context();if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome'&&w.method==='POST')return receipt('create',1,7);throw Error('unexpected request');},control.store);
  const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:control.store,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request});
  await client.loadContext();client.prepareCreate(form());await client.submit();await client.acknowledgeReceipt();
  const q={version:1 as const,requestId:'22222222-2222-4222-8222-222222222222',fingerprint:'e'.repeat(64),operation:'create' as const,welcomeId:0,expectedRevision:0,actorId:4,corpId:'corp',ownerNonce:'33333333-3333-4333-8333-333333333333'};control.setSlot(q);
  await expect(client.readReceiptDetail()).rejects.toThrow('welcome_outcome_unresolved');expect(client.state().phase).toBe('uncertain');expect(control.peek()).toEqual(q);expect(calls.some(x=>x.path==='/work/welcome/7')).toBe(false);
 });
 it('hides the old receipt and keeps its durable reference if the session changes before direct acknowledgment',async()=>{
  const one={},two={},control=pendingMemoryControl(),calls:WelcomeWireRequest[]=[];let session=one;
  const request=withReservation(async w=>{calls.push(w);if(w.path==='/work/welcome/context')return context();if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome'&&w.method==='POST')return receipt('create',1,7);throw Error('unexpected request');},control.store);
  const observed=vi.fn(async(w:WelcomeWireRequest,s:object)=>request(w,s));
  const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:control.store,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request:observed});
  await client.loadContext();client.prepareCreate(form());await client.submit();expect(control.peek()?.requestId).toBe(key);session=two;
  await expect(client.acknowledgeReceipt()).rejects.toThrow('welcome_session_changed');expect(client.state()).toMatchObject({phase:'invalidated',receipt:null,detail:null});expect(control.peek()?.requestId).toBe(key);
  expect(observed.mock.calls.some(([wire])=>wire.path==='/work/welcome/reservation/settle')).toBe(false);
 });
 it('hides the receipt and preserves its durable reference if recovery identity changes at acknowledgment',async()=>{
  const session={},control=pendingMemoryControl();let changed=false;
  const request=withReservation(async w=>{if(w.path==='/work/welcome/context')return context();if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:changed?'other':'corp',authorization:'HOLD'});if(w.path==='/work/welcome'&&w.method==='POST')return receipt('create',1,7);throw Error('unexpected request');},control.store);
  const observed=vi.fn(async(w:WelcomeWireRequest,s:object)=>request(w,s));const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:control.store,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request:observed});
  await client.loadContext();client.prepareCreate(form());await client.submit();changed=true;
  await expect(client.acknowledgeReceipt()).rejects.toThrow();expect(client.state()).toMatchObject({phase:'invalidated',receipt:null,detail:null});expect(control.peek()?.requestId).toBe(key);
  expect(observed.mock.calls.some(([wire])=>wire.path==='/work/welcome/reservation/settle')).toBe(false);
 });
 it('retains the original submitted receipt for same-session readback under freshly checked context',async()=>{
  const session={},store=pendingMemory(),calls:WelcomeWireRequest[]=[];
  const request=withReservation(async w=>{calls.push(w);if(w.path==='/work/welcome/context')return context();if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome'&&w.method==='POST')return receipt('create',1,7);if(w.path==='/work/welcome/7')return detail();throw Error('unexpected request');},store);
  const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:store,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request});
  await client.loadContext();client.prepareCreate(form());await client.submit();await client.acknowledgeReceipt();expect((await client.readReceiptDetail()).welcomeId).toBe(7);expect(client.state().receipt?.requestId).toBe(key);expect(calls.filter(w=>w.path==='/work/welcome/context')).toHaveLength(2);
 });
 it('never publishes a receipt detail when the session changes while the fresh context is in flight',async()=>{
  const one={},two={},store=pendingMemory(),calls:WelcomeWireRequest[]=[];let session=one,delay=false,release!:(v:WelcomeWireResponse)=>void,started!:()=>void;
  const reached=new Promise<void>(r=>{started=r;});
  const request=withReservation(async w=>{calls.push(w);if(w.path==='/work/welcome/context'){if(delay){started();return new Promise(resolve=>{release=resolve;});}return context();}if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome'&&w.method==='POST')return receipt('create',1,7);if(w.path==='/work/welcome/7')return detail();throw Error('unexpected request');},store);
  const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:store,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request});
  await client.loadContext();client.prepareCreate(form());await client.submit();await client.acknowledgeReceipt();delay=true;const result=client.readReceiptDetail();await reached;session=two;release(context());
  await expect(result).rejects.toThrow();expect(client.state()).toMatchObject({phase:'invalidated',receipt:null,detail:null});expect(calls.some(w=>w.path==='/work/welcome/7')).toBe(false);
 });
 it('keeps the historical delete receipt when current detail returns 404 without fabricating a row or replaying deletion',async()=>{
  const session={},store=pendingMemory(),calls:WelcomeWireRequest[]=[];let deleted=false;
  const request=withReservation(async w=>{calls.push(w);if(w.path==='/work/welcome/context')return context();if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome/7'&&w.method==='GET')return deleted?{httpStatus:404,headers:{},body:{status:404,msg:'not found',data:null}}:detail();if(w.path==='/work/welcome/7'&&w.method==='DELETE'){deleted=true;return receipt('delete',4,7);}throw Error('unexpected request');},store);
  const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:store,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request});
  await client.loadContext();await client.loadDetail(7);client.prepareDelete();await client.submit();await client.acknowledgeReceipt();
  await expect(client.readReceiptDetail()).rejects.toThrow('welcome_detail_unavailable');expect(client.state().receipt).toMatchObject({operation:'delete',requestId:key,welcomeId:7});expect(client.state().detail).toBeNull();expect(()=>client.prepareUpdate(form())).toThrow('welcome_detail_required');expect(calls.filter(w=>w.method==='DELETE')).toHaveLength(1);
 });
 it('cannot publish late detail or receipt after explicit invalidation during the final readback GET',async()=>{
  const session={},store=pendingMemory(),calls:WelcomeWireRequest[]=[];let release!:(v:WelcomeWireResponse)=>void,started!:()=>void;const reached=new Promise<void>(r=>{started=r;});
  const request=withReservation(async w=>{calls.push(w);if(w.path==='/work/welcome/context')return context();if(w.path==='/work/welcome/recovery-context')return response({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});if(w.path==='/work/welcome'&&w.method==='POST')return receipt('create',1,7);if(w.path==='/work/welcome/7'&&w.method==='GET'){started();return new Promise(resolve=>{release=resolve;});}throw Error('unexpected request');},store);
  const client=createWelcomeCrudClient({currentSession:()=>session,pendingStore:store,newRequestId:()=>key,newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',fingerprint:async()=> 'c'.repeat(64),request});
  await client.loadContext();client.prepareCreate(form());await client.submit();await client.acknowledgeReceipt();const result=client.readReceiptDetail();await reached;client.invalidateSession();release(detail());
  await expect(result).rejects.toThrow();expect(client.state()).toMatchObject({phase:'invalidated',receipt:null,detail:null});expect(()=>client.prepareCreate(form())).toThrow();expect(calls.filter(w=>w.path==='/work/welcome'&&w.method==='POST')).toHaveLength(1);
 });
 it('requires a real context and rejects unauthenticated or list-only edit intents',async()=>{
  const f=fixture();expect(()=>f.client.prepareCreate(form())).toThrow(/session_changed/);f.queue.push(context());await f.client.loadContext();expect(()=>f.client.prepareUpdate(form())).toThrow(/detail_required/);expect(()=>f.client.prepareDelete()).toThrow(/detail_required/);
  f.changeSession(null);expect(f.client.state().phase).toBe('invalidated');expect(()=>f.client.prepareCreate(form())).toThrow(/session_changed/);
 });
 it('preserves exact stored JSON/null and duplicate userids after matching strong ETag',async()=>{
  const f=fixture();f.queue.push(context(),detail());await f.client.loadContext();const d=await f.client.loadDetail(7);expect(d.data.attachments).toBeNull();expect(d.data.content).toBeNull();expect(d.data.userids).toEqual(['u1','u1']);expect(Object.isFrozen(d.data.userids)).toBe(true);expect(f.calls[1]!.wire.headers).toEqual({'If-Welcome-Context':`"${scope}"`});
 });
 it.each(['W/"3"','"2"',undefined])('rejects unusable detail ETag %s',async tag=>{
  const f=fixture();const r=detail();f.queue.push(context(),{...r,headers:tag===undefined?{}:{ETag:tag}});await f.client.loadContext();await expect(f.client.loadDetail(7)).rejects.toThrow(/detail_unavailable/);expect(f.client.state().detail).toBeNull();expect(()=>f.client.prepareDelete()).toThrow(/detail_required/);
 });
 it('freezes body bytes, key, context and revision before the first send',async()=>{
  const f=fixture();f.queue.push(context(),detail(),receipt('update',4,7));await f.client.loadContext();await f.client.loadDetail(7);const body=form();f.client.prepareUpdate(body);body.content='changed';body.userids.push('other');await f.client.submit();const sent=f.calls[2]!.wire;expect(sent.headers).toEqual({'If-Welcome-Context':`"${scope}"`,'Idempotency-Key':key,'If-Match':'"3"','Content-Type':'application/json'});expect(JSON.parse(sent.body!)).toEqual(form());expect(Object.isFrozen(sent.headers)).toBe(true);expect(f.client.state().phase).toBe('awaiting-ack');expect(f.client.state().receipt!.authorization).toBe('HOLD');await f.client.acknowledgeReceipt();expect(f.client.state().phase).toBe('committed');
 });
 it('uses no body for delete and requires a previously read current revision',async()=>{
  const f=fixture();f.queue.push(context(),detail(),receipt('delete',4,7));await f.client.loadContext();await f.client.loadDetail(7);f.client.prepareDelete();await f.client.submit();expect(f.calls[2]!.wire.method).toBe('DELETE');expect(f.calls[2]!.wire.headers['If-Match']).toBe('"3"');expect(Object.hasOwn(f.calls[2]!.wire,'body')).toBe(false);
 });
 it('retains one request after network loss and only manually retries identical bytes',async()=>{
  const f=fixture();f.queue.push(context(),new Error('network'),receipt());await f.client.loadContext();f.client.prepareCreate(form());await expect(f.client.submit()).rejects.toThrow(/outcome_unknown/);expect(f.client.state().phase).toBe('uncertain');expect(()=>f.client.prepareCreate(form())).toThrow(/outcome_unresolved/);expect(()=>f.client.discardPrepared()).toThrow(/outcome_unresolved/);await expect(f.client.submit()).rejects.toThrow(/intent_required/);await f.client.retry();expect(f.calls[1]!.wire).toBe(f.calls[2]!.wire);expect(f.client.state().phase).toBe('awaiting-ack');expect(()=>f.client.prepareCreate(form())).toThrow(/outcome_unresolved/);
 });
 it.each([
  {httpStatus:503,headers:{},body:{status:400,msg:'unavailable',data:null}},
  response(null),{httpStatus:200,headers:{},body:{status:410001,msg:'login',data:null}},
  response({status:200,msg:'ok',data:{}}),
  response({version:1,kind:'written',operation:'create',requestId:'bad',welcomeId:9,revision:1,ownerDigest:digest,authorization:'HOLD'}),
  response({version:1,kind:'written',operation:'update',requestId:key,welcomeId:9,revision:1,ownerDigest:digest,authorization:'HOLD'}),
  response({version:1,kind:'written',operation:'create',requestId:key,welcomeId:9,revision:2,ownerDigest:digest,authorization:'HOLD'}),
  response({version:1,kind:'written',operation:'create',requestId:key,welcomeId:9,revision:1,ownerDigest:digest,authorization:'SEND'}),
 ])('never turns a missing/mismatched receipt into success',async bad=>{
  const f=fixture();f.queue.push(context(),bad);await f.client.loadContext();f.client.prepareCreate(form());await expect(f.client.submit()).rejects.toThrow(/outcome_unknown/);expect(f.client.state().receipt).toBeNull();expect(f.client.state().pending!.requestId).toBe(key);expect(f.client.state().phase).toBe('uncertain');
 });
 it('retains UNKNOWN when a config change rejects same-byte replay',async()=>{
  const f=fixture();f.queue.push(context(),new Error('lost ack'),{httpStatus:200,headers:{},body:{status:400,msg:'scope/filter changed',data:null}});await f.client.loadContext();f.client.prepareCreate(form());await expect(f.client.submit()).rejects.toThrow();await expect(f.client.retry()).rejects.toThrow(/outcome_unknown/);expect(f.calls[1]!.wire).toBe(f.calls[2]!.wire);expect(f.client.state().pending!.attempts).toBe(2);await expect(f.client.loadContext()).rejects.toThrow(/outcome_unresolved/);
 });
 it('has a single in-flight write and hides late results from a replacement account',async()=>{
  const f=fixture();let resolve!:(r:WelcomeWireResponse)=>void;f.queue.push(context(),new Promise(r=>{resolve=r;}));await f.client.loadContext();f.client.prepareCreate(form());const result=f.client.submit();await vi.waitFor(()=>expect(f.calls).toHaveLength(2));await expect(f.client.retry()).rejects.toThrow(/in_flight/);expect(()=>f.client.prepareDelete()).toThrow(/in_flight/);f.changeSession({});expect(f.client.state()).toMatchObject({phase:'invalidated',detail:null,receipt:null,pending:null});resolve(receipt());await expect(result).rejects.toThrow(/session_changed/);await expect(f.client.loadContext()).rejects.toThrow(/outcome_unresolved/);expect(f.calls).toHaveLength(2);
 });
 it('allows discarding only an unsent intent and never reuses a generated key',async()=>{
  const f=fixture();f.queue.push(context());await f.client.loadContext();f.client.prepareCreate(form());f.client.discardPrepared();expect(f.client.state().phase).toBe('ready');expect(()=>f.client.prepareCreate(form())).toThrow(/request_key_invalid/);expect(f.calls).toHaveLength(1);
 });
 it('rejects form accessors without executing them and snapshots explicit null unchanged',async()=>{
  const f=fixture();f.queue.push(context(),detail());await f.client.loadContext();await f.client.loadDetail(7);let invoked=false;const body=form();Object.defineProperty(body,'content',{enumerable:true,get:()=>{invoked=true;return 'x';}});expect(()=>f.client.prepareUpdate(body)).toThrow(/protocol_invalid/);expect(invoked).toBe(false);f.client.prepareUpdate({...form(),attachments:null});expect(f.client.state().phase).toBe('prepared');expect(f.calls).toHaveLength(2);
 });
 it('refuses overflowing revision without generating a mutation',async()=>{
  const f=fixture();f.queue.push(context(),detail(2147483647));await f.client.loadContext();await f.client.loadDetail(7);expect(()=>f.client.prepareDelete()).toThrow(/detail_required/);expect(()=>f.client.prepareUpdate(form())).toThrow(/detail_required/);
 });
});
