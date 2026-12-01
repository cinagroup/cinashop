import {describe,it,expect,vi} from 'vitest';
import {webcrypto,createHash} from 'node:crypto';
import {pendingMemoryControl,withReservation} from './welcome-pending-memory.fixture';
import {createWelcomeCrudClient,type WelcomeWireRequest,type WelcomeWireResponse} from '../../../view/admin-ts/src/utils/welcomeCrudProtocol';
import {welcomeWireFingerprint,type DurableWelcomePending,type PendingStore,type ConfirmedWelcomeHistory} from '../../../view/admin-ts/src/utils/welcomePendingStore';
const id='01234567-89ab-4cde-8fab-0123456789ab',owner='12345678-9abc-4def-8abc-123456789abc',scope='a'.repeat(64),fp='c'.repeat(64),digest='b'.repeat(64);
const reply=(data:unknown):WelcomeWireResponse=>({httpStatus:200,headers:{},body:{status:200,msg:'ok',data}});
const context=reply({version:2,kind:'welcome-context',scopeKey:scope,actorId:4,corpId:'corp',authorization:'HOLD'});
const recovery=reply({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});
const receipt={version:1,kind:'written',operation:'create',requestId:id,welcomeId:9,revision:1,ownerDigest:digest,authorization:'HOLD'};
const outcome=(recorded:boolean)=>reply({version:1,kind:recorded?'recorded':'unresolved',requestId:id,fingerprint:fp,receipt:recorded?{...receipt,kind:'replayed'}:null,authorization:'HOLD'});
const form={type:1,content:'private welcome',attachments:[],userids:['sensitive member'],sort:0};
/** Semantic double: not a native browser persistence test. */
const memory=pendingMemoryControl;
function client(store:PendingStore,handler:(wire:WelcomeWireRequest)=>Promise<WelcomeWireResponse>){const session={};let normalContext=false, preflight=false;return createWelcomeCrudClient({currentSession:()=>session,request:withReservation(async wire=>{if(wire.path==='/work/welcome/recovery-context'&&normalContext&&!preflight){preflight=true;return recovery;}const result=await handler(wire);if(wire.path==='/work/welcome/context')normalContext=true;return result;},store),newRequestId:()=>id,newOwnerNonce:()=>owner,pendingStore:store,fingerprint:async()=>fp});}
describe('durable welcome recovery — semantic fixture',()=>{
 it('commits only minimal metadata before HTTP and preserves it after lost ACK',async()=>{
  const m=memory();const send=vi.fn(async(w:WelcomeWireRequest)=>{if(w.path.endsWith('/context'))return context;expect(m.peek()).not.toBeNull();expect(JSON.stringify(m.peek())).not.toContain('private welcome');expect(JSON.stringify(m.peek())).not.toContain('sensitive member');throw Error('lost ack');});
  const c=client(m.store,send);await c.loadContext();c.prepareCreate(form);await expect(c.submit()).rejects.toThrow(/outcome_unknown/);expect(m.peek()).toMatchObject({requestId:id,fingerprint:fp,actorId:4,corpId:'corp',ownerNonce:owner});expect(c.state().phase).toBe('uncertain');
 });
 it('preflights live manage before reserving and does not write when that check fails',async()=>{
  const m=memory(),session={},request=vi.fn(async(w:WelcomeWireRequest)=>w.path==='/work/welcome/context'?context:Promise.reject(Error('no manage')));
  const c=createWelcomeCrudClient({currentSession:()=>session,request:withReservation(request,m.store),newRequestId:()=>id,newOwnerNonce:()=>owner,pendingStore:m.store,fingerprint:async()=>fp});
  await c.loadContext();c.prepareCreate(form);await expect(c.submit()).rejects.toThrow('welcome_pre_send_unavailable');
  expect(m.peek()).toBeNull();expect(request.mock.calls.map(x=>x[0].path)).toEqual(['/work/welcome/context','/work/welcome/recovery-context']);expect(c.state().phase).toBe('prepared');
 });
 it('blocks network send when durable reserve fails',async()=>{
  const m=memory(), failing={...m.store,reserve:async()=>{throw Error('quota');}};const send=vi.fn(async()=>context);const c=client(failing,send);await c.loadContext();c.prepareCreate(form);await expect(c.submit()).rejects.toThrow();expect(send).toHaveBeenCalledTimes(1);
 });
 it('blocks context and new writes on reload when an active slot exists',async()=>{
  const m=memory(),first=client(m.store,async w=>w.path.endsWith('/context')?context:Promise.reject(Error('lost')));
  await first.loadContext();first.prepareCreate(form);await expect(first.submit()).rejects.toThrow();
  const network=vi.fn(async()=>context),reloaded=client(m.store,network);await reloaded.loadContext();
  expect(network).not.toHaveBeenCalled();expect(reloaded.state().phase).toBe('uncertain');
  expect(()=>reloaded.prepareCreate(form)).toThrow();
 });
 it('never sends a write when the session changes after reservation',async()=>{
  const m=memory(),original={},replacement={};let active=original;
  const store={...m.store,reserve:async(v:DurableWelcomePending)=>{await m.store.reserve(v);active=replacement;}};
  const request=vi.fn(async(w:WelcomeWireRequest)=>w.path==='/work/welcome/context'?context:recovery);
  const c=createWelcomeCrudClient({currentSession:()=>active,request:withReservation(request,store),newRequestId:()=>id,newOwnerNonce:()=>owner,pendingStore:store,fingerprint:async()=>fp});
  await c.loadContext();c.prepareCreate(form);await expect(c.submit()).rejects.toThrow();
  expect(request.mock.calls.map(x=>x[0].path)).toEqual(['/work/welcome/context','/work/welcome/recovery-context']);expect(m.peek()).not.toBeNull();expect(c.state().phase).toBe('invalidated');
 });
 it('reload only reconciles with independent current identity; unresolved keeps slot',async()=>{
  const m=memory(), first=client(m.store,async w=>w.path.endsWith('/context')?context:Promise.reject(Error('lost')));await first.loadContext();first.prepareCreate(form);await expect(first.submit()).rejects.toThrow();
  const calls:string[]=[];const later=client(m.store,async w=>{calls.push(w.path);return w.path.endsWith('/recovery-context')?recovery:outcome(false);});
  expect(await later.recover()).toBeNull();expect(calls).toEqual(['/work/welcome/recovery-context','/work/welcome/outcome']);expect(m.peek()).not.toBeNull();expect(later.state().phase).toBe('uncertain');
 });
 it('cross-tab reconciliation clears only confirmed slot; original retry cannot create a new one',async()=>{
  const m=memory(),firstSend=vi.fn(async(w:WelcomeWireRequest)=>w.path.endsWith('/context')?context:Promise.reject(Error('lost'))),first=client(m.store,firstSend);await first.loadContext();first.prepareCreate(form);await expect(first.submit()).rejects.toThrow();
  const later=client(m.store,async w=>w.path.endsWith('/recovery-context')?recovery:outcome(true));expect(await later.recover()).toMatchObject({...receipt,kind:'replayed'});expect(later.state().phase).toBe('awaiting-ack');expect(m.peek()).not.toBeNull();await later.acknowledgeReceipt();expect(m.peek()).toBeNull();await expect(first.retry()).rejects.toThrow();expect(firstSend).toHaveBeenCalledTimes(2);expect(m.peek()).toBeNull();
 });
 it('reconciles its original P after another tab archives P and the slot is empty',async()=>{
  const m=memory(),calls:WelcomeWireRequest[]=[];
  const first=client(m.store,async w=>{calls.push(w);return w.path==='/work/welcome/context'?context:w.path==='/work/welcome/recovery-context'?recovery:w.path==='/work/welcome/outcome'?outcome(true):Promise.reject(Error('lost'));});
  await first.loadContext();first.prepareCreate(form);await expect(first.submit()).rejects.toThrow();const p=m.peek()!;
  await m.store.completeMatching(p,receipt as ConfirmedWelcomeHistory['receipt']);expect(m.peek()).toBeNull();
  const result=await first.recover();expect(result).toMatchObject({...receipt,kind:'replayed'});expect(first.state().phase).toBe('awaiting-ack');await first.acknowledgeReceipt();expect(first.state().phase).toBe('committed');expect(m.history()).toHaveLength(1);
  expect(JSON.parse(calls.find(w=>w.path==='/work/welcome/outcome')!.body!)).toEqual({requestId:id,fingerprint:fp});
 });
 it('confirms P while preserving Q and only queries Q on the next explicit reconciliation',async()=>{
  const m=memory(),queries:string[]=[],qid='22222222-2222-4222-8222-222222222222';
  const first=client(m.store,async w=>{
   if(w.path==='/work/welcome/context')return context;if(w.path==='/work/welcome/recovery-context')return recovery;
   if(w.path==='/work/welcome/outcome'){const q=JSON.parse(w.body!);queries.push(q.requestId);return q.requestId===id?outcome(true):reply({version:1,kind:'unresolved',requestId:qid,fingerprint:'d'.repeat(64),receipt:null,authorization:'HOLD'});}
   throw Error('lost');
  });
  await first.loadContext();first.prepareCreate(form);await expect(first.submit()).rejects.toThrow();const p=m.peek()!;
  await m.store.completeMatching(p,receipt as ConfirmedWelcomeHistory['receipt']);
  const q=Object.freeze({...p,requestId:qid,fingerprint:'d'.repeat(64),ownerNonce:'33333333-3333-4333-8333-333333333333'});m.setSlot(q);
  expect(await first.recover()).toMatchObject({...receipt,kind:'replayed'});expect(queries).toEqual([id]);expect(m.peek()).toEqual(q);
  expect(first.state()).toMatchObject({phase:'awaiting-ack',pending:null,receipt:{requestId:id}});expect(JSON.stringify(first.state())).not.toContain(qid);expect(()=>first.prepareCreate(form)).toThrow();await first.acknowledgeReceipt();expect(first.state().phase).toBe('uncertain');expect(m.peek()).toEqual(q);
  expect(await first.recover()).toBeNull();expect(queries).toEqual([id,qid]);expect(m.peek()).toEqual(q);expect(first.state().phase).toBe('uncertain');
 });
 it('unresolved P never touches or queries a replacement Q',async()=>{
  const m=memory(),queries:string[]=[],qid='22222222-2222-4222-8222-222222222222';
  const first=client(m.store,async w=>{if(w.path==='/work/welcome/context')return context;if(w.path==='/work/welcome/recovery-context')return recovery;if(w.path==='/work/welcome/outcome'){queries.push(JSON.parse(w.body!).requestId);return outcome(false);}throw Error('lost');});
  await first.loadContext();first.prepareCreate(form);await expect(first.submit()).rejects.toThrow();const p=m.peek()!,q={...p,requestId:qid,fingerprint:'d'.repeat(64)};m.setSlot(q);
  expect(await first.recover()).toBeNull();expect(queries).toEqual([id]);expect(m.peek()).toEqual(q);expect(first.state()).toMatchObject({phase:'uncertain',pending:{requestId:id},receipt:null});expect(m.history()).toHaveLength(0);
 });
 it('a same-key different slot or conflicting existing history cannot be cleared or presented as success',async()=>{
  for(const conflict of ['slot','history'] as const){
   const m=memory(),first=client(m.store,async w=>w.path==='/work/welcome/context'?context:w.path==='/work/welcome/recovery-context'?recovery:w.path==='/work/welcome/outcome'?outcome(true):Promise.reject(Error('lost')));
   await first.loadContext();first.prepareCreate(form);await expect(first.submit()).rejects.toThrow();const p=m.peek()!;
   if(conflict==='slot')m.setSlot({...p,ownerNonce:'33333333-3333-4333-8333-333333333333'});
   else await m.store.reconcileConfirmed(p,{...receipt,ownerDigest:'d'.repeat(64)} as ConfirmedWelcomeHistory['receipt']);
   const before=m.peek();await first.recover();await expect(first.acknowledgeReceipt()).rejects.toThrow();expect(m.peek()).toEqual(before);expect(first.state()).toMatchObject({phase:'awaiting-ack',receipt:{requestId:id}});
  }
 });
 it('does not return success to an obsolete session after archiving P with Q remaining',async()=>{
  const m=memory(),one={},two={};let active=one;const qid='22222222-2222-4222-8222-222222222222';
  const store={...m.store,reconcileConfirmed:async(v:DurableWelcomePending,r:ConfirmedWelcomeHistory['receipt'])=>{const x=await m.store.reconcileConfirmed(v,r);active=two;return x;}};
  const c=createWelcomeCrudClient({currentSession:()=>active,request:withReservation(async w=>w.path==='/work/welcome/context'?context:w.path==='/work/welcome/recovery-context'?recovery:w.path==='/work/welcome/outcome'?outcome(true):Promise.reject(Error('lost')),store),newRequestId:()=>id,newOwnerNonce:()=>owner,pendingStore:store,fingerprint:async()=>fp});
  await c.loadContext();c.prepareCreate(form);await expect(c.submit()).rejects.toThrow();const p=m.peek()!,q={...p,requestId:qid,fingerprint:'d'.repeat(64)};m.setSlot(q);
  await c.recover();await expect(c.acknowledgeReceipt()).rejects.toThrow();expect(c.state()).toMatchObject({phase:'invalidated',pending:null,receipt:null});expect(m.peek()).toEqual(q);expect(m.history()).toHaveLength(1);
 });
 it('does not issue recovery HTTP if the session changes while waiting for the lock',async()=>{
  const m=memory(),one={},two={};let active=one, block=false, release!:()=>void, entered!:()=>void;
  const waiting=new Promise<void>(resolve=>{entered=resolve;});
  const store={...m.store,exclusive:async<T>(fn:()=>Promise<T>):Promise<T>=>{if(block){entered();await new Promise<void>(resolve=>{release=resolve;});}return m.store.exclusive(fn);}};
  const request=vi.fn(async(w:WelcomeWireRequest)=>w.path==='/work/welcome/context'?context:w.path==='/work/welcome/recovery-context'?recovery:Promise.reject(Error('lost')));
  const c=createWelcomeCrudClient({currentSession:()=>active,request:withReservation(request,store),newRequestId:()=>id,newOwnerNonce:()=>owner,pendingStore:store,fingerprint:async()=>fp});
  await c.loadContext();c.prepareCreate(form);await expect(c.submit()).rejects.toThrow();const p=m.peek();
  block=true;const result=c.recover();await waiting;const calls=request.mock.calls.length;active=two;release();
  await expect(result).rejects.toThrow();expect(request).toHaveBeenCalledTimes(calls);expect(m.peek()).toEqual(p);expect(m.history()).toHaveLength(0);expect(c.state().phase).toBe('invalidated');
 });
 it('does not issue history HTTP if the session changes while waiting for the lock',async()=>{
  const m=memory(),one={},two={};let active=one, release!:()=>void, entered!:()=>void;
  const waiting=new Promise<void>(resolve=>{entered=resolve;});
  const store={...m.store,exclusive:async<T>(fn:()=>Promise<T>):Promise<T>=>{entered();await new Promise<void>(resolve=>{release=resolve;});return m.store.exclusive(fn);}};
  const request=vi.fn(async()=>recovery);
  const c=createWelcomeCrudClient({currentSession:()=>active,request:withReservation(request,store),newRequestId:()=>id,newOwnerNonce:()=>owner,pendingStore:store,fingerprint:async()=>fp});
  const result=c.history();await waiting;active=two;release();
  await expect(result).rejects.toThrow();expect(request).not.toHaveBeenCalled();expect(m.peek()).toBeNull();expect(m.history()).toHaveLength(0);expect(c.state().phase).toBe('invalidated');
 });
 it('keeps P and a replacement Q untouched when current server identity differs',async()=>{
  const m=memory(),qid='22222222-2222-4222-8222-222222222222';let recoveryCount=0;
  const c=client(m.store,async w=>{if(w.path==='/work/welcome/context')return context;if(w.path==='/work/welcome/recovery-context'){recoveryCount++;return reply({version:1,kind:'welcome-recovery-context',actorId:5,corpId:'corp',authorization:'HOLD'});}throw Error('unexpected outcome or lost write');});
  await c.loadContext();c.prepareCreate(form);await expect(c.submit()).rejects.toThrow();const p=m.peek()!,q={...p,requestId:qid,fingerprint:'d'.repeat(64)};m.setSlot(q);
  await expect(c.recover()).rejects.toThrow();expect(recoveryCount).toBe(1);expect(m.peek()).toEqual(q);expect(m.history()).toHaveLength(0);expect(c.state()).toMatchObject({phase:'uncertain',pending:{requestId:id},receipt:null});
 });
 it('identity mismatch never asks for outcome or clears the slot',async()=>{
  const m=memory(),first=client(m.store,async w=>w.path.endsWith('/context')?context:Promise.reject(Error('lost')));await first.loadContext();first.prepareCreate(form);await expect(first.submit()).rejects.toThrow();
  const request=vi.fn(async()=>reply({version:1,kind:'welcome-recovery-context',actorId:5,corpId:'corp',authorization:'HOLD'}));const later=client(m.store,request);await expect(later.recover()).rejects.toThrow();expect(request).toHaveBeenCalledTimes(1);expect(m.peek()).not.toBeNull();
 });
 it('keeps confirmed history scoped to the reauthenticated actor and corp',async()=>{
  const m=memory(), first=client(m.store,async w=>{
   if(w.path==='/work/welcome/context')return context;
   if(w.path==='/work/welcome/recovery-context')return recovery;
   if(w.path==='/work/welcome/outcome')return outcome(true);
   if(w.path==='/work/welcome')return reply(receipt);
   throw Error('unexpected history fixture request');
  });
  await first.loadContext();first.prepareCreate(form);await first.submit();expect(first.state().phase).toBe('awaiting-ack');expect(m.peek()).not.toBeNull();await first.acknowledgeReceipt();expect(m.peek()).toBeNull();
  const reloaded=client(m.store,async w=>w.path.endsWith('/recovery-context')?recovery:outcome(true));const rows=await reloaded.history();
  expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({actorId:4,corpId:'corp',requestId:id,fingerprint:fp,receipt:{...receipt,kind:'replayed'}});
  expect(JSON.stringify(rows)).not.toContain('private welcome');expect(JSON.stringify(rows)).not.toContain(owner);
  const other=client(m.store,async()=>reply({version:1,kind:'welcome-recovery-context',actorId:5,corpId:'corp',authorization:'HOLD'}));
  expect(await other.history()).toEqual([]);
  const revoked=client(m.store,async w=>w.path.endsWith('/recovery-context')?recovery:outcome(false));expect(await revoked.history()).toEqual([]);
 });
 it('retains confirmed history if session changes after atomic completion but before UI acknowledgement',async()=>{
  const m=memory(),original={},replacement={};let active=original;
  const store={...m.store,reconcileConfirmed:async(v:DurableWelcomePending,r:ConfirmedWelcomeHistory['receipt'])=>{const result=await m.store.reconcileConfirmed(v,r);active=replacement;return result;}};
  const c=createWelcomeCrudClient({currentSession:()=>active,request:withReservation(async w=>w.path==='/work/welcome/context'?context:w.path==='/work/welcome/recovery-context'?recovery:reply(receipt),store),newRequestId:()=>id,newOwnerNonce:()=>owner,pendingStore:store,fingerprint:async()=>fp});
  await c.loadContext();c.prepareCreate(form);await c.submit();expect(c.state().phase).toBe('awaiting-ack');await expect(c.acknowledgeReceipt()).rejects.toThrow();expect(c.state().phase).toBe('invalidated');expect(m.peek()).toBeNull();
  const reloaded=client(m.store,async w=>w.path.endsWith('/recovery-context')?recovery:outcome(true));expect(await reloaded.history()).toHaveLength(1);
 });
 it('does not permit a concurrent recovery clear to pass the lock while HTTP is in flight',async()=>{
  const m=memory();let resolve!:(v:WelcomeWireResponse)=>void;let postStarted!:()=>void;
  const started=new Promise<void>(r=>{postStarted=r;});
  const first=client(m.store,async w=>{if(w.path.endsWith('/context'))return context;postStarted();return new Promise(r=>{resolve=r;});});
  await first.loadContext();first.prepareCreate(form);const sending=first.submit();await started;
  const observe=vi.fn(async(w:WelcomeWireRequest)=>w.path.endsWith('/recovery-context')?recovery:outcome(true));
  const later=client(m.store,observe), recoveryAttempt=later.recover();await Promise.resolve();expect(observe).not.toHaveBeenCalled();
  resolve(reply(receipt));await sending;expect(await recoveryAttempt).toMatchObject({...receipt,kind:'replayed'});expect(later.state().phase).toBe('awaiting-ack');expect(m.peek()).not.toBeNull();
 });
 it('matches the independently supplied Unicode and escaping vector',async()=>{
  const wire={method:'POST',path:'/work/welcome',headers:{'If-Welcome-Context':`"${scope}"`},body:'{"content":"雪\\n\\"x","attachments":[]}'};
  expect(await welcomeWireFingerprint(wire,webcrypto.subtle as unknown as SubtleCrypto)).toBe('390e825bcec0ebd05dffb073ab35ae25bb1adebabed53cc24f68f66ce91d077f');
 });
 it('uses the fixed ordered original-wire JSON hash, not parsed business fields',async()=>{
  const wire={method:'PUT',path:'/work/welcome/7',headers:{'If-Welcome-Context':`"${scope}"`,'If-Match':'"3"'},body:'{"content":"你好\\n"}'};
  const expected=createHash('sha256').update('cinashop.welcome.wire.v225\n'+JSON.stringify({version:1,method:wire.method,path:wire.path,context:wire.headers['If-Welcome-Context'],ifMatch:wire.headers['If-Match'],body:wire.body}),'utf8').digest('hex');
  expect(await welcomeWireFingerprint(wire,webcrypto.subtle as unknown as SubtleCrypto)).toBe(expected);
 });
});
