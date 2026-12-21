import { readDurablePending, type DurableWelcomePending, type ConfirmedWelcomeHistory, type PendingStore } from './welcomePendingContract';
/** Uninstalled client protocol for the bound welcome HTTP candidate. Client
 * handles/tags isolate intent; server authentication remains authoritative. */
export type WelcomeOperation='create'|'update'|'delete';
export type WelcomeJSON=null|string|number|boolean|WelcomeJSON[]|{[key:string]:WelcomeJSON};
export interface WelcomeWireRequest {readonly method:'GET'|'POST'|'PUT'|'DELETE';readonly path:string;readonly headers:Readonly<Record<string,string>>;readonly body?:string}
export interface WelcomeWireResponse {readonly httpStatus:number;readonly headers:Readonly<Record<string,string|undefined>>;readonly body:unknown}
export interface WelcomeClientPorts {
 currentSession():object|null;
 request(request:WelcomeWireRequest,capturedSession:object):Promise<WelcomeWireResponse>;
 newRequestId():string;
 newOwnerNonce():string;
 pendingStore:PendingStore;
 fingerprint(wire:WelcomeWireRequest):Promise<string>;
}
export interface WelcomeClientDetail {
 readonly version:1;readonly kind:'welcome';readonly welcomeId:number;readonly revision:number;readonly ownerDigest:string;
 readonly data:Readonly<{type:number;content:string|null;attachments:WelcomeJSON;userids:readonly string[];sort:number}>;
 readonly authorization:'HOLD';
}
export interface WelcomeClientReceipt {readonly version:1;readonly kind:'written'|'replayed';readonly operation:WelcomeOperation;readonly requestId:string;readonly welcomeId:number;readonly revision:number;readonly ownerDigest:string;readonly authorization:'HOLD'}
export type WelcomeClientPhase='idle'|'loading'|'ready'|'prepared'|'submitting'|'uncertain'|'awaiting-ack'|'committed'|'invalidated';
export interface WelcomeClientState {
 readonly phase:WelcomeClientPhase;readonly detail:WelcomeClientDetail|null;readonly receipt:WelcomeClientReceipt|null;
 readonly pending:Readonly<{operation:WelcomeOperation;requestId:string;welcomeId:number;expectedRevision:number;attempts:number}>|null;
 readonly error:string|null;
}
export class WelcomeClientError extends Error {constructor(readonly code:string){super(code);this.name='WelcomeClientError';}}
const fail=(code:string):never=>{throw new WelcomeClientError(code);};
const int=(v:unknown,min:number,max=2147483647):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
function object(v:unknown):Record<string,unknown> {
 if(v===null||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail('welcome_protocol_invalid');
 const out:Record<string,unknown>=Object.create(null);
 for(const k of Reflect.ownKeys(v)){if(typeof k!=='string')return fail('welcome_protocol_invalid');const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return fail('welcome_protocol_invalid');out[k]=d.value;}
 return out;
}
function exact(v:unknown,keys:readonly string[]):Record<string,unknown>{const o=object(v);if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return fail('welcome_protocol_invalid');return o;}
function copyJSON(value:unknown):WelcomeJSON {
 const active=new WeakSet<object>();
 function visit(v:unknown):WelcomeJSON {
  if(v===null||typeof v==='string'||typeof v==='boolean')return v;
  if(typeof v==='number'){if(!Number.isFinite(v))return fail('welcome_protocol_invalid');return v;}
  if(!v||typeof v!=='object'||active.has(v))return fail('welcome_protocol_invalid');active.add(v);
  let out:WelcomeJSON;
  if(Array.isArray(v)){
   if(Object.getPrototypeOf(v)!==Array.prototype||Reflect.ownKeys(v).length!==v.length+1)return fail('welcome_protocol_invalid');
   const a:WelcomeJSON[]=[];for(let i=0;i<v.length;i++){const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!d.enumerable||!('value'in d))return fail('welcome_protocol_invalid');a.push(visit(d.value));}out=a;
  }else{const a:{[key:string]:WelcomeJSON}=Object.create(null);for(const [k,x]of Object.entries(object(v)))a[k]=visit(x);out=a;}
  active.delete(v);return out;
 }
 return visit(value);
}
function freeze<T>(value:T):T{if(value&&typeof value==='object'){for(const item of Object.values(value))freeze(item);Object.freeze(value);}return value;}
function envelope(response:WelcomeWireResponse):unknown {
 const r=exact(response,['httpStatus','headers','body']);
 if(r.httpStatus!==200)return fail('welcome_response_unconfirmed');
 const body=exact(r.body,['status','msg','data']);if(body.status!==200||typeof body.msg!=='string')return fail('welcome_response_unconfirmed');return body.data;
}
function header(response:WelcomeWireResponse,key:string):string|undefined {
 const headers=object(response.headers);const values=Object.keys(headers).filter(k=>k.toLowerCase()===key.toLowerCase());
 if(values.length>1)return fail('welcome_protocol_invalid');if(!values.length)return undefined;const value=headers[values[0]!];if(typeof value!=='string')return fail('welcome_protocol_invalid');return value;
}
interface Identity {readonly actorId:number;readonly corpId:string}
function identity(x:Record<string,unknown>):Identity {
 if(!int(x.actorId,1)||typeof x.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/.test(x.corpId))return fail('welcome_protocol_invalid');
 return Object.freeze({actorId:x.actorId,corpId:x.corpId});
}
function readContext(response:WelcomeWireResponse):Readonly<Identity & {scopeKey:string}> {
 const x=exact(envelope(response),['version','kind','scopeKey','actorId','corpId','authorization']);
 if(x.version!==2||x.kind!=='welcome-context'||!hash(x.scopeKey)||x.authorization!=='HOLD')return fail('welcome_protocol_invalid');return Object.freeze({...identity(x),scopeKey:x.scopeKey});
}
function readRecoveryContext(response:WelcomeWireResponse):Identity {
 const x=exact(envelope(response),['version','kind','actorId','corpId','authorization']);
 if(x.version!==1||x.kind!=='welcome-recovery-context'||x.authorization!=='HOLD')return fail('welcome_protocol_invalid');return identity(x);
}
type Reservation=Readonly<{requestId:string;fingerprint:string;operation:WelcomeOperation;welcomeId:number;expectedRevision:number;actorId:number;corpId:string;state:'reserved'|'committed'|'acknowledged'|'void'}>;
function readReservation(response:WelcomeWireResponse):Reservation|null {
 const x=exact(envelope(response),['version','kind','reservation','authorization']);
 if(x.version!==1||x.kind!=='welcome-reservation'||x.authorization!=='HOLD')return fail('welcome_protocol_invalid');
 if(x.reservation===null)return null;
 const r=exact(x.reservation,['requestId','fingerprint','operation','welcomeId','expectedRevision','actorId','corpId','state']);
 if(!uuid(r.requestId)||!hash(r.fingerprint)||!['create','update','delete'].includes(r.operation as string)||!int(r.actorId,1)||typeof r.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/.test(r.corpId)||!int(r.welcomeId,0)||!int(r.expectedRevision,0)||!['reserved','committed','acknowledged','void'].includes(r.state as string)||(r.operation==='create'?(r.welcomeId!==0||r.expectedRevision!==0):(r.welcomeId===0||r.expectedRevision===0||r.expectedRevision===2147483647)))return fail('welcome_protocol_invalid');
 return Object.freeze(r) as unknown as Reservation;
}
function matchReservation(r:Reservation|null,p:DurableWelcomePending):Reservation {
 if(!r||r.requestId!==p.requestId||r.fingerprint!==p.fingerprint||r.operation!==p.operation||r.welcomeId!==p.welcomeId||r.expectedRevision!==p.expectedRevision||r.actorId!==p.actorId||r.corpId!==p.corpId)return fail('welcome_reservation_mismatch');return r;
}
function reservationRequest(body:unknown):WelcomeWireRequest{return Object.freeze({method:'POST',path:'/work/welcome/reservation',headers:Object.freeze({'Content-Type':'application/json'}),body:JSON.stringify(body)});}
function settlementRequest(p:DurableWelcomePending,action:'ack'|'void'):WelcomeWireRequest{return Object.freeze({method:'POST',path:'/work/welcome/reservation/settle',headers:Object.freeze({'Content-Type':'application/json'}),body:JSON.stringify({version:1,requestId:p.requestId,fingerprint:p.fingerprint,operation:p.operation,welcomeId:p.welcomeId,expectedRevision:p.expectedRevision,action})});}
function readDetail(response:WelcomeWireResponse,id:number):WelcomeClientDetail {
 const x=exact(copyJSON(envelope(response)),['version','kind','welcomeId','revision','ownerDigest','data','authorization']);
 if(x.version!==1||x.kind!=='welcome'||x.welcomeId!==id||!int(x.revision,1)||!hash(x.ownerDigest)||x.authorization!=='HOLD'||header(response,'etag')!==`"${x.revision}"`)return fail('welcome_protocol_invalid');
 const d=exact(x.data,['type','content','attachments','userids','sort']);
 if(!int(d.type,-32768,32767)||!int(d.sort,-2147483648)||(d.content!==null&&typeof d.content!=='string')||!Array.isArray(d.userids)||d.userids.some(v=>typeof v!=='string'))return fail('welcome_protocol_invalid');
 return freeze(x) as unknown as WelcomeClientDetail;
}
function writeBody(body:unknown):string {
 const x=exact(copyJSON(body),['type','content','attachments','userids','sort']);
 // Snapshot raw JSON only. PHP applies defaults/coercion and the configured
 // filter before business/storage checks. A client length/null/empty check
 // here could reject input which that trusted filter legitimately transforms.
 // The server owns semantics; this does not certify the full PHP filter port.
 return JSON.stringify({type:x.type,content:x.content,attachments:x.attachments,userids:x.userids,sort:x.sort});
}
interface Pending {operation:WelcomeOperation;requestId:string;welcomeId:number;expectedRevision:number;attempts:number;wire:WelcomeWireRequest;session:object;ownerNonce:string;identity:Identity;durable:DurableWelcomePending|null;localPrepared:boolean}
function readReceipt(response:WelcomeWireResponse,p:Pending):WelcomeClientReceipt {
 const x=exact(copyJSON(envelope(response)),['version','kind','operation','requestId','welcomeId','revision','ownerDigest','authorization']);
 if(x.version!==1||!['written','replayed'].includes(x.kind as string)||x.operation!==p.operation||x.requestId!==p.requestId||!int(x.welcomeId,1)||(p.operation!=='create'&&x.welcomeId!==p.welcomeId)||x.revision!==(p.operation==='create'?1:p.expectedRevision+1)||!hash(x.ownerDigest)||x.authorization!=='HOLD')return fail('welcome_response_unconfirmed');return freeze(x) as unknown as WelcomeClientReceipt;
}
function readOutcome(response:WelcomeWireResponse, p:Pick<DurableWelcomePending,'requestId'|'fingerprint'|'operation'|'welcomeId'|'expectedRevision'>):WelcomeClientReceipt|null {
 const x=exact(copyJSON(envelope(response)),['version','kind','requestId','fingerprint','receipt','authorization']);
 if(x.version!==1||x.requestId!==p.requestId||x.fingerprint!==p.fingerprint||x.authorization!=='HOLD')return fail('welcome_protocol_invalid');
 if(x.kind==='unresolved'&&x.receipt===null)return null;
 if(x.kind!=='recorded')return fail('welcome_protocol_invalid');
 const r=exact(x.receipt,['version','kind','operation','requestId','welcomeId','revision','ownerDigest','authorization']);
 if(r.version!==1||r.kind!=='replayed'||r.operation!==p.operation||r.requestId!==p.requestId||!int(r.welcomeId,1)||(p.operation!=='create'&&r.welcomeId!==p.welcomeId)||r.revision!==(p.operation==='create'?1:p.expectedRevision+1)||!hash(r.ownerDigest)||r.authorization!=='HOLD')return fail('welcome_protocol_invalid');
 return freeze(r) as unknown as WelcomeClientReceipt;
}
export function createWelcomeCrudClient(ports:WelcomeClientPorts) {
 let phase:WelcomeClientPhase='idle',error:string|null=null,detail:WelcomeClientDetail|null=null,receipt:WelcomeClientReceipt|null=null;
 let session:object|null=null,contextKey:string|null=null,actor:Identity|null=null,pending:Pending|null=null,durable:DurableWelcomePending|null=null,busy=false,epoch=0;
 let receiptIdentity:Readonly<{session:object;actorId:number;corpId:string}>|null=null;
 const usedKeys=new Set<string>();
 function invalidateSession():void {
  epoch++;phase='invalidated';detail=null;receipt=null;receiptIdentity=null;contextKey=null;actor=null;error='welcome_session_changed';
  // An unsent intent can be discarded. Once dispatched, keep its bytes privately;
  // no replacement account may resend or see them; metadata permits only reauthenticated read-only recovery.
  if(pending?.attempts===0)pending=null;
 }
 function assertSession(captured=session,generation=epoch):object {
  if(!captured||ports.currentSession()!==captured||generation!==epoch){if(phase!=='invalidated')invalidateSession();return fail('welcome_session_changed');}return captured;
 }
 function isInvalidated():boolean{return phase==='invalidated';}
 function noPending():void{if(busy)return fail('welcome_request_in_flight');if(durable)return fail('welcome_outcome_unresolved');if(pending)return fail(pending.attempts?'welcome_outcome_unresolved':'welcome_intent_prepared');}
 function state():WelcomeClientState {
  if(session&&ports.currentSession()!==session&&phase!=='invalidated')invalidateSession();
  return Object.freeze({phase,detail,receipt,pending:phase==='invalidated'||!pending||pending.session!==session||ports.currentSession()!==pending.session?null:Object.freeze({operation:pending.operation,requestId:pending.requestId,welcomeId:pending.welcomeId,expectedRevision:pending.expectedRevision,attempts:pending.attempts}),error});
 }
 async function loadContext():Promise<void> {
  noPending();const captured=ports.currentSession();if(!captured)return fail('welcome_session_unavailable');
  // A displayed receipt may return only after the new context has itself
  // confirmed the same session, actor, corp and scope; otherwise hide it.
  const previousReceipt=session===captured?receipt:null,previousReceiptIdentity=session===captured?receiptIdentity:null,previousActor=session===captured?actor:null,previousScope=session===captured?contextKey:null;
  let mayRestoreReceipt=false;
  session=captured;contextKey=null;actor=null;detail=null;receipt=null;receiptIdentity=null;const generation=++epoch;busy=true;phase='loading';error=null;
  try{
   const existing=await ports.pendingStore.exclusive(()=>ports.pendingStore.load());assertSession(captured,generation);
   if(existing){durable=existing;phase='uncertain';error='welcome_outcome_unresolved';return;}
   const r=await ports.request(Object.freeze({method:'GET',path:'/work/welcome/context',headers:Object.freeze({})}),captured);assertSession(captured,generation);
   const value=readContext(r);mayRestoreReceipt=!!previousReceipt&&!!previousActor&&previousScope===value.scopeKey&&previousActor.actorId===value.actorId&&previousActor.corpId===value.corpId;contextKey=value.scopeKey;actor=Object.freeze({actorId:value.actorId,corpId:value.corpId});
   await ports.pendingStore.exclusive(async()=>{assertSession(captured,generation);const existing=await ports.pendingStore.load();assertSession(captured,generation);if(existing){durable=existing;return;}
    const found=readReservation(await ports.request(Object.freeze({method:'GET',path:'/work/welcome/reservation',headers:Object.freeze({})}),captured));assertSession(captured,generation);
    if(found){if(found.actorId!==value.actorId||found.corpId!==value.corpId||!['reserved','committed'].includes(found.state))return fail('welcome_reservation_mismatch');
     const nonce=ports.newOwnerNonce();if(!uuid(nonce)||nonce===found.requestId)return fail('welcome_owner_invalid');const {state:_state,...reference}=found;const local=readDurablePending({version:1,...reference,ownerNonce:nonce});await ports.pendingStore.reserve(local);assertSession(captured,generation);durable=local;}
   });assertSession(captured,generation);phase=durable?'uncertain':'ready';error=durable?'welcome_outcome_unresolved':null;if(durable){contextKey=null;actor=null;}
  }catch{contextKey=null;actor=null;if(!isInvalidated()){receipt=mayRestoreReceipt?previousReceipt:null;receiptIdentity=mayRestoreReceipt?previousReceiptIdentity:null;phase='idle';error='welcome_context_unavailable';}throw new WelcomeClientError(error??'welcome_session_changed');}
  finally{busy=false;}
 }
 async function loadDetail(id:number, expectedScope?:string):Promise<WelcomeClientDetail> {
  noPending();if(!int(id,1))return fail('welcome_reference_invalid');const captured=assertSession();if(!contextKey)return fail('welcome_context_required');
  if(expectedScope!==undefined&&(!hash(expectedScope)||expectedScope!==contextKey))return fail('welcome_scope_mismatch');
  const generation=epoch;busy=true;phase='loading';detail=null;error=null;
  try{const r=await ports.request(freeze({method:'GET' as const,path:`/work/welcome/${id}`,headers:{'If-Welcome-Context':`"${contextKey}"`}}),captured);assertSession(captured,generation);detail=readDetail(r,id);phase='ready';return detail;}
  catch{if(!isInvalidated()){phase='ready';error='welcome_detail_unavailable';}throw new WelcomeClientError(error??'welcome_session_changed');}
  finally{busy=false;}
 }
 /** A receipt is evidence of one historic write, not a current context. Re-read
  * the real current context and reservation state, then bind the detail GET to
  * its fresh scope only after checking the receipt's authenticated identity. */
 async function readReceiptDetail():Promise<WelcomeClientDetail> {
  noPending();const captured=assertSession(),shown=receipt,owner=receiptIdentity,priorEpoch=epoch;
  if(!shown||!owner||owner.session!==captured)return fail('welcome_receipt_required');
  await loadContext();assertSession(captured,priorEpoch+1);noPending();
  if(phase!=='ready'||!actor||actor.actorId!==owner.actorId||actor.corpId!==owner.corpId||!contextKey){
   invalidateSession();return fail('welcome_identity_mismatch');
  }
  receipt=shown;receiptIdentity=owner;
  return loadDetail(shown.welcomeId);
 }
 function prepare(operation:WelcomeOperation,body?:unknown):void {
  noPending();const captured=assertSession();if(phase!=='ready'||!contextKey||!actor)return fail('welcome_context_required');
  if(operation!=='create'&&(!detail||detail.revision===2147483647))return fail('welcome_detail_required');
  const text=operation==='delete'?undefined:writeBody(body),key=ports.newRequestId();if(!uuid(key)||usedKeys.has(key))return fail('welcome_request_key_invalid');
  const id=operation==='create'?0:detail!.welcomeId,rev=operation==='create'?0:detail!.revision;
  const headers:Record<string,string>={'If-Welcome-Context':`"${contextKey}"`,'Idempotency-Key':key};if(operation!=='create')headers['If-Match']=`"${rev}"`;if(text!==undefined)headers['Content-Type']='application/json';
  const wire=freeze({method:operation==='create'?'POST' as const:operation==='update'?'PUT' as const:'DELETE' as const,path:operation==='create'?'/work/welcome':`/work/welcome/${id}`,headers,...(text===undefined?{}:{body:text})});
  const ownerNonce=ports.newOwnerNonce();if(!uuid(ownerNonce)||ownerNonce===key)return fail('welcome_owner_invalid');
  pending={operation,requestId:key,welcomeId:id,expectedRevision:rev,attempts:0,wire,session:captured,ownerNonce,identity:actor,durable:null,localPrepared:false};usedKeys.add(key);receipt=null;receiptIdentity=null;error=null;phase='prepared';
 }
 async function dispatch(retry:boolean):Promise<WelcomeClientReceipt> {
  if(busy)return fail('welcome_request_in_flight');const p=pending;
  if(!p||phase!==(retry?'uncertain':'prepared'))return fail(retry?'welcome_retry_unavailable':'welcome_intent_required');
  const captured=assertSession(p.session),generation=epoch,first=p.attempts===0;busy=true;phase='submitting';error=null;
  try{
   const fingerprint=await ports.fingerprint(p.wire);assertSession(captured,generation);if(!hash(fingerprint))return fail('welcome_protocol_invalid');
   const saved:DurableWelcomePending=Object.freeze({version:1,requestId:p.requestId,fingerprint,operation:p.operation,welcomeId:p.welcomeId,expectedRevision:p.expectedRevision,actorId:p.identity.actorId,corpId:p.identity.corpId,ownerNonce:p.ownerNonce});
   if(p.durable&&p.durable.fingerprint!==fingerprint)return fail('welcome_protocol_invalid');
   return await ports.pendingStore.exclusive(async()=>{
    assertSession(captured,generation);
    if(first){
     const ready=await ports.request(Object.freeze({method:'GET',path:'/work/welcome/recovery-context',headers:Object.freeze({})}),captured);assertSession(captured,generation);
     const who=readRecoveryContext(ready);if(who.actorId!==p.identity.actorId||who.corpId!==p.identity.corpId)return fail('welcome_identity_mismatch');
    }
    p.attempts++;
    if(first){p.durable=saved;await ports.pendingStore.reserve(saved);assertSession(captured,generation);await ports.pendingStore.assertMatch(saved);assertSession(captured,generation);p.localPrepared=true;}
    else {if(!p.durable)return fail('welcome_outcome_unresolved');
     if(!p.localPrepared){const existing=await ports.pendingStore.load();assertSession(captured,generation);if(!existing){await ports.pendingStore.reserve(p.durable);assertSession(captured,generation);}await ports.pendingStore.assertMatch(p.durable);assertSession(captured,generation);p.localPrepared=true;}
     else {await ports.pendingStore.assertMatch(p.durable);assertSession(captured,generation);}}
    durable=saved;assertSession(captured,generation);
    const reference={version:1,requestId:saved.requestId,fingerprint:saved.fingerprint,operation:saved.operation,welcomeId:saved.welcomeId,expectedRevision:saved.expectedRevision};
    const reserved=matchReservation(readReservation(await ports.request(reservationRequest(reference),captured)),saved);assertSession(captured,generation);
    if(!['reserved','committed','acknowledged'].includes(reserved.state))return fail('welcome_reservation_mismatch');
    const r=await ports.request(p.wire,captured);assertSession(captured,generation);const ack=readReceipt(r,p);
    // Keep the server fence active until the user explicitly confirms the shown receipt.
    receipt=ack;receiptIdentity=Object.freeze({session:captured,...p.identity});durable=saved;pending=null;detail=null;phase='awaiting-ack';return ack;
   });
  }catch{if(!isInvalidated()){phase=p.attempts===0?'prepared':'uncertain';error=p.attempts===0?'welcome_pre_send_unavailable':'welcome_write_outcome_unknown';}throw new WelcomeClientError(error??'welcome_session_changed');}
  finally{busy=false;}
 }
 async function recover():Promise<WelcomeClientReceipt|null> {
  if(busy)return fail('welcome_request_in_flight');if(pending&&pending.attempts===0)return fail('welcome_intent_prepared');
  const captured=ports.currentSession();if(!captured)return fail('welcome_session_unavailable');
  // Pin the original attempted/captured request before any await. An empty or
  // replaced global slot must never redirect this recovery to another request.
  const original=pending?.durable??durable;
  session=captured;contextKey=null;actor=null;detail=null;receipt=null;receiptIdentity=null;const generation=++epoch;busy=true;phase='loading';error=null;
  try{return await ports.pendingStore.exclusive(async()=>{
   assertSession(captured,generation);
   let record=original;
   if(!record){record=await ports.pendingStore.load();assertSession(captured,generation);if(record)durable=record;}
   const r=await ports.request(Object.freeze({method:'GET',path:'/work/welcome/recovery-context',headers:Object.freeze({})}),captured);assertSession(captured,generation);
   const who=readRecoveryContext(r);
   if(!record){const found=readReservation(await ports.request(Object.freeze({method:'GET',path:'/work/welcome/reservation',headers:Object.freeze({})}),captured));assertSession(captured,generation);
    if(found){if(found.actorId!==who.actorId||found.corpId!==who.corpId||!['reserved','committed'].includes(found.state))return fail('welcome_reservation_mismatch');const nonce=ports.newOwnerNonce();if(!uuid(nonce)||nonce===found.requestId)return fail('welcome_owner_invalid');const {state:_state,...reference}=found;record=readDurablePending({version:1,...reference,ownerNonce:nonce});await ports.pendingStore.reserve(record);assertSession(captured,generation);durable=record;}}
   if(!record){phase=pending||durable?'uncertain':'idle';error=pending||durable?'welcome_outcome_unresolved':null;return null;}
   if(who.actorId!==record.actorId||who.corpId!==record.corpId)return fail('welcome_identity_mismatch');
   const body=JSON.stringify({requestId:record.requestId,fingerprint:record.fingerprint});
   const result=await ports.request(Object.freeze({method:'POST',path:'/work/welcome/outcome',headers:Object.freeze({'Content-Type':'application/json'}),body}),captured);assertSession(captured,generation);
   const ack=readOutcome(result,record);
   if(!ack){durable=record;phase='uncertain';error='welcome_outcome_unresolved';return null;}
   durable=record;pending=null;receipt=ack;receiptIdentity=Object.freeze({session:captured,...who});phase='awaiting-ack';error=null;return ack;
  });}catch{if(!isInvalidated()){phase='uncertain';error='welcome_outcome_unresolved';}throw new WelcomeClientError(error??'welcome_session_changed');}
  finally{busy=false;}
 }
 async function acknowledgeReceipt():Promise<WelcomeClientReceipt> {
  if(busy)return fail('welcome_request_in_flight');const original=durable,shown=receipt,owner=receiptIdentity;
  if(phase!=='awaiting-ack'||!original||!shown||!owner)return fail('welcome_receipt_required');
  const captured=assertSession(owner.session);
  session=captured;const generation=++epoch;busy=true;phase='loading';error=null;
  try{return await ports.pendingStore.exclusive(async()=>{assertSession(captured,generation);
   const who=readRecoveryContext(await ports.request(Object.freeze({method:'GET',path:'/work/welcome/recovery-context',headers:Object.freeze({})}),captured));assertSession(captured,generation);
   if(who.actorId!==original.actorId||who.corpId!==original.corpId){invalidateSession();return fail('welcome_identity_mismatch');}
   const body=JSON.stringify({requestId:original.requestId,fingerprint:original.fingerprint});
   const current=readOutcome(await ports.request(Object.freeze({method:'POST',path:'/work/welcome/outcome',headers:Object.freeze({'Content-Type':'application/json'}),body}),captured),original);assertSession(captured,generation);
   if(!current||current.operation!==shown.operation||current.requestId!==shown.requestId||current.welcomeId!==shown.welcomeId||current.revision!==shown.revision||current.ownerDigest!==shown.ownerDigest)return fail('welcome_response_unconfirmed');
   const settled=matchReservation(readReservation(await ports.request(settlementRequest(original,'ack'),captured)),original);assertSession(captured,generation);if(settled.state!=='acknowledged')return fail('welcome_reservation_mismatch');
   const reconciled=await ports.pendingStore.reconcileConfirmed(original,current);assertSession(captured,generation);
   const remaining=reconciled.remaining===null?null:readDurablePending(reconciled.remaining);
   if(remaining&&remaining.requestId===original.requestId)return fail('welcome_protocol_invalid');
   durable=remaining;pending=null;receipt=current;receiptIdentity=Object.freeze({session:captured,...who});phase=remaining?'uncertain':'committed';error=remaining?'welcome_other_outcome_unresolved':null;return current;
  });}catch{if(!isInvalidated()){phase='awaiting-ack';error='welcome_ack_unconfirmed';}throw new WelcomeClientError(error??'welcome_session_changed');}finally{busy=false;}
 }
 async function voidReservation():Promise<void> {
  if(busy)return fail('welcome_request_in_flight');if(pending&&pending.attempts===0)return fail('welcome_intent_prepared');
  const captured=ports.currentSession();if(!captured)return fail('welcome_session_unavailable');const original=pending?.durable??durable;
  if(!original)return fail('welcome_reservation_unavailable');
  session=captured;contextKey=null;actor=null;detail=null;receipt=null;receiptIdentity=null;const generation=++epoch;busy=true;phase='loading';error=null;
  try{await ports.pendingStore.exclusive(async()=>{assertSession(captured,generation);
   const who=readRecoveryContext(await ports.request(Object.freeze({method:'GET',path:'/work/welcome/recovery-context',headers:Object.freeze({})}),captured));assertSession(captured,generation);
   if(who.actorId!==original.actorId||who.corpId!==original.corpId)return fail('welcome_identity_mismatch');
   const reply=matchReservation(readReservation(await ports.request(settlementRequest(original,'void'),captured)),original);assertSession(captured,generation);if(reply.state!=='void')return fail('welcome_reservation_mismatch');
   const result=await ports.pendingStore.clearVoided(original);assertSession(captured,generation);const remaining=result.remaining===null?null:readDurablePending(result.remaining);
   if(remaining&&remaining.requestId===original.requestId)return fail('welcome_protocol_invalid');durable=remaining;pending=null;phase=remaining?'uncertain':'idle';error=remaining?'welcome_other_outcome_unresolved':null;
  });}catch{if(!isInvalidated()){phase='uncertain';error='welcome_outcome_unresolved';}throw new WelcomeClientError(error??'welcome_session_changed');}finally{busy=false;}
 }
 async function history():Promise<readonly ConfirmedWelcomeHistory[]> {
  if(busy)return fail('welcome_request_in_flight');if(pending&&pending.attempts===0)return fail('welcome_intent_prepared');
  const captured=ports.currentSession();if(!captured)return fail('welcome_session_unavailable');
  session=captured;contextKey=null;actor=null;detail=null;receipt=null;receiptIdentity=null;const generation=++epoch;busy=true;phase='loading';error=null;
  try{return await ports.pendingStore.exclusive(async()=>{
   assertSession(captured,generation);
   const r=await ports.request(Object.freeze({method:'GET',path:'/work/welcome/recovery-context',headers:Object.freeze({})}),captured);assertSession(captured,generation);
   const who=readRecoveryContext(r);const result=await ports.pendingStore.listHistory(who.actorId,who.corpId);assertSession(captured,generation);
   const verified:ConfirmedWelcomeHistory[]=[];
   for(const item of result){
    const local=item.receipt, body=JSON.stringify({requestId:item.requestId,fingerprint:item.fingerprint});
    const response=await ports.request(Object.freeze({method:'POST',path:'/work/welcome/outcome',headers:Object.freeze({'Content-Type':'application/json'}),body}),captured);assertSession(captured,generation);
    const reference={requestId:item.requestId,fingerprint:item.fingerprint,operation:local.operation,welcomeId:local.operation==='create'?0:local.welcomeId,expectedRevision:local.operation==='create'?0:local.revision-1};
    const actual=readOutcome(response,reference);
    if(actual && actual.welcomeId===local.welcomeId && actual.revision===local.revision && actual.ownerDigest===local.ownerDigest)verified.push(item);
   }
   phase=durable||pending?'uncertain':'idle';return Object.freeze(verified);
  });}catch{if(!isInvalidated()){phase=durable||pending?'uncertain':'idle';error='welcome_history_unavailable';}throw new WelcomeClientError(error??'welcome_session_changed');}
  finally{busy=false;}
 }
 function discardPrepared():void{if(busy||!pending||pending.attempts!==0||phase!=='prepared')return fail('welcome_outcome_unresolved');pending=null;phase='ready';error=null;}
 return Object.freeze({state,loadContext,loadDetail,readReceiptDetail,prepareCreate:(body:unknown)=>prepare('create',body),prepareUpdate:(body:unknown)=>prepare('update',body),prepareDelete:()=>prepare('delete'),submit:()=>dispatch(false),retry:()=>dispatch(true),recover,acknowledgeReceipt,voidReservation,history,discardPrepared,invalidateSession});
}
export type WelcomeCrudClient=ReturnType<typeof createWelcomeCrudClient>;
