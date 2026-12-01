import type {DurableWelcomePending,PendingStore,ConfirmedWelcomeHistory} from '../../../view/admin-ts/src/utils/welcomePendingStore';
/** Behavioral double only; neither IndexedDB atomicity nor browser locks are proven. */
export function pendingMemoryControl() {
 let value:DurableWelcomePending|null=null,tail=Promise.resolve();const history:ConfirmedWelcomeHistory[]=[];
 const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
 const match=(v:DurableWelcomePending)=>{if(!value||!same(value,v))throw Error('mismatch');};
 const equivalent=(a:ConfirmedWelcomeHistory['receipt'],b:ConfirmedWelcomeHistory['receipt'])=>a.version===b.version && a.operation===b.operation && a.requestId===b.requestId && a.welcomeId===b.welcomeId && a.revision===b.revision && a.ownerDigest===b.ownerDigest && a.authorization===b.authorization;
 const reconcile=(v:DurableWelcomePending,receipt:ConfirmedWelcomeHistory['receipt'])=>{
  if(value&&value.requestId===v.requestId&&!same(value,v))throw Error('active conflict');
  const old=history.find(h=>h.actorId===v.actorId&&h.corpId===v.corpId&&h.requestId===v.requestId);
  if(old&&(old.fingerprint!==v.fingerprint||!equivalent(old.receipt,receipt)))throw Error('history conflict');
  if(!old)history.push({version:1,actorId:v.actorId,corpId:v.corpId,requestId:v.requestId,fingerprint:v.fingerprint,confirmedAt:Date.now(),receipt});
  if(value&&same(value,v))value=null;
  return {remaining:value};
 };
 const store:PendingStore={exclusive:<T>(fn:()=>Promise<T>)=>{const p=tail.then(fn);tail=p.then(()=>{},()=>{});return p;},load:async()=>value,reserve:async v=>{if(value)throw Error('occupied');value=Object.freeze({...v});},assertMatch:async v=>match(v),completeMatching:async(v,receipt)=>{match(v);reconcile(v,receipt);},reconcileConfirmed:async(v,receipt)=>reconcile(v,receipt),clearVoided:async v=>{if(value&&value.requestId===v.requestId&&!same(value,v))throw Error('active conflict');if(history.some(h=>h.actorId===v.actorId&&h.corpId===v.corpId&&h.requestId===v.requestId))throw Error('history conflict');if(value&&same(value,v))value=null;return {remaining:value};},listHistory:async(actor,corp)=>history.filter(x=>x.actorId===actor&&x.corpId===corp)};
 return {store,peek:()=>value,history:()=>history.slice(),setSlot:(v:DurableWelcomePending|null)=>{value=v;}};
}
export function pendingMemory():PendingStore{return pendingMemoryControl().store;}
/** Compatibility double for earlier single-client protocol tests.  Stateful server
 * uniqueness and ACK-loss cases are covered separately, not by this helper. */
export function withReservation(handler:(w:import('../../../view/admin-ts/src/utils/welcomeCrudProtocol').WelcomeWireRequest,s:object)=>Promise<import('../../../view/admin-ts/src/utils/welcomeCrudProtocol').WelcomeWireResponse>,store:PendingStore,actorId=4,corpId='corp') {
 let row:Record<string,unknown>|null=null, recorded:Record<string,unknown>|null=null;
 const envelope=(reservation:unknown)=>({httpStatus:200,headers:{},body:{status:200,msg:'ok',data:{version:1,kind:'welcome-reservation',reservation,authorization:'HOLD'}}});
 return async (w:import('../../../view/admin-ts/src/utils/welcomeCrudProtocol').WelcomeWireRequest,s:object)=>{
  if(w.path==='/work/welcome/reservation'&&w.method==='GET')return envelope(null);
  if(w.path==='/work/welcome/reservation'&&w.method==='POST'){const x=JSON.parse(w.body!);row={requestId:x.requestId,fingerprint:x.fingerprint,operation:x.operation,welcomeId:x.welcomeId,expectedRevision:x.expectedRevision,actorId,corpId,state:'reserved'};return envelope(row);}
  if(w.path==='/work/welcome/outcome'&&recorded){const x=JSON.parse(w.body!);if(x.requestId===recorded.requestId)return {httpStatus:200,headers:{},body:{status:200,msg:'ok',data:{version:1,kind:'recorded',requestId:x.requestId,fingerprint:x.fingerprint,receipt:{...recorded,kind:'replayed'},authorization:'HOLD'}}};}
  if(w.path==='/work/welcome/reservation/settle'){
   const x=JSON.parse(w.body!);const current=await store.load();
   const ref=row??(current?{requestId:current.requestId,fingerprint:current.fingerprint,operation:current.operation,welcomeId:current.welcomeId,expectedRevision:current.expectedRevision,actorId:current.actorId,corpId:current.corpId}: {requestId:x.requestId,fingerprint:x.fingerprint,operation:x.operation,welcomeId:x.welcomeId,expectedRevision:x.expectedRevision,actorId,corpId});
   return envelope({...ref,state:x.action==='ack'?'acknowledged':'void'});
  }
  const result=await handler(w,s);
  if(w.path==='/work/welcome'&&w.method==='POST'||/^\/work\/welcome\/[1-9][0-9]*$/.test(w.path)&&['PUT','DELETE'].includes(w.method)){
   const data=(result.body as {data?:Record<string,unknown>})?.data;
   if(data?.version===1&&['written','replayed'].includes(data.kind as string))recorded=data;
  }
  if(w.path==='/work/welcome/outcome'){
   const data=(result.body as {data?:{kind?:string;requestId?:string;fingerprint?:string;receipt?:{operation?:string;welcomeId?:number;revision?:number}}})?.data;
   if(data?.kind==='recorded'&&data.receipt){const r=data.receipt;recorded=r as Record<string,unknown>;row={requestId:data.requestId,fingerprint:data.fingerprint,operation:r.operation,welcomeId:r.operation==='create'?0:r.welcomeId,expectedRevision:r.operation==='create'?0:(r.revision??1)-1,actorId,corpId,state:'committed'};}
  }
  return result;
 };
}
