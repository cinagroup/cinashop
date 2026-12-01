import type {DbClient} from '@/lib/di';
import {createCallbackHoldPort,type CallbackHoldTransaction} from './EnterpriseWechatCallbackHoldPorts';
import {createCallbackIntentStore} from './EnterpriseWechatCallbackIntentPorts';
import {readAndPlanRetainedCallback} from './EnterpriseWechatCallbackRetainedFlow';
import {resolveCallbackRecipient} from './EnterpriseWechatCallbackRecipient';
import {countChannelForProjection} from './EnterpriseWechatChannelCounterPort';
import {readWelcomeMaterial} from './EnterpriseWechatWelcomeMaterial';
import type {MediaContentServer} from './EnterpriseWechatMediaContent';
import {planLiveWelcome} from './EnterpriseWechatCallbackWelcomeLive';
import {createQueuePorts,prepareQueueTx,queueCorp,queueId,queueLane,queuePositive} from './EnterpriseWechatCallbackQueuePorts';

type Data=Record<string,unknown>;
const invalid=():never=>{throw Error('callback_queue_worker_invalid');};
function record(v:unknown):Data{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();return v as Data;}
function data(r:Data,k:string):unknown{const d=Object.getOwnPropertyDescriptor(r,k);if(!d||!d.enumerable||!('value'in d))return invalid();return d.value;}
function input(v:unknown,keys:readonly string[]):Data{const r=record(v);if(Reflect.ownKeys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))return invalid();const o:Data=Object.create(null);for(const k of keys)o[k]=data(r,k);return Object.freeze(o);}
function number(v:unknown,min:number,max:number):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)return invalid();return v;}
/** A recorded HOLD draft may be historical replay. It proves neither a new
 * timely insert nor delivery authority. Only DB finish can settle this claim. */
function welcomeOutcome(value:unknown,holdId:string):'WAIT'|'DRAFT_RECORDED'|'WELCOME_EXPIRED'{
 const kind=data(record(value),'kind');
 if(kind==='unavailable'){
  const r=input(value,['kind','reason','holdId','authorization']);
  if(r.holdId!==holdId||r.authorization!=='HOLD'||!['source_held','client_unavailable','expired','redacted','missing','welcome_code_unavailable','welcome_source_unavailable','skipped'].includes(r.reason as string))return invalid();
  return r.reason==='expired'?'WELCOME_EXPIRED':'WAIT';
 }
 const r=input(value,['kind','holdId','receipt','authorization','requiresTrustedTransactionVerification','eventTimeRevisionProven']);
 if(kind!=='draft_recorded'||r.holdId!==holdId||r.authorization!=='HOLD'||r.requiresTrustedTransactionVerification!==true||r.eventTimeRevisionProven!==false)return invalid();
 const s=input(r.receipt,['version','kind','holdId','type','actionKey','payloadHash','intentHash','authorization','sourceCheck']);
 if(s.version!==1||s.kind!=='recorded'||s.holdId!==holdId||s.type!=='WELCOME_SEND'||s.authorization!=='HOLD'||s.sourceCheck!=='welcome_unverified'||['actionKey','payloadHash','intentHash'].some(k=>typeof s[k]!=='string'||!/^[0-9a-f]{64}$/u.test(s[k] as string)))return invalid();
 return 'DRAFT_RECORDED';
}
type Run=<T>(fn:(tx:DbClient)=>Promise<T>)=>Promise<T>;
/** Does not certify physical connection/COMMIT, role, tenant scope, or all-writer
 * fences. Same callback receives every actual port; errors propagate unchanged. */
function transaction<T>(runner:Run,fn:(tx:DbClient,active:()=>void)=>Promise<T>):Promise<T>{
 return (async()=>{let invoked=false,completed=false,closed=false,violated=false;let result:T|undefined;
  try{await runner(async tx=>{if(closed||invoked){violated=true;return invalid();}invoked=true;if(!tx||typeof tx.execute!=='function')return invalid();
   const active=()=>{if(closed||violated)return invalid();};await prepareQueueTx(tx);active();const guarded=new Proxy(tx,{get(target,key){const value=Reflect.get(target,key,target);if(key==='execute'&&typeof value==='function')return (...args:unknown[])=>{active();return Reflect.apply(value,target,args);};return typeof value==='function'?value.bind(target):value;}});result=await fn(guarded,active);active();completed=true;return result;
  });}finally{closed=true;}if(!invoked||!completed||violated)return invalid();return result as T;})();
}
/** `scope` comes only from a future trusted server dispatcher. It is never a
 * proof of authorization. No input accepts clientId, welcome code or payload. */
export function createCallbackQueueWorker(db:Pick<DbClient,'transaction'>,scope:unknown,contentServer?:MediaContentServer){
 if(!db||typeof db.transaction!=='function')return invalid();const corpId=queueCorp(scope);
 const runner:Run=async <T>(fn:(tx:DbClient)=>Promise<T>):Promise<T>=>db.transaction<T>(async tx=>fn(tx as unknown as DbClient),{isolationLevel:'read committed',accessMode:'read write'});
 const inTx=<T>(fn:(tx:DbClient,active:()=>void)=>Promise<T>)=>transaction(runner,fn);
 const ref=(eventId:number)=>Object.freeze({version:1 as const,corpId,eventId});
 const heldPort=(tx:DbClient)=>{const sameTx:CallbackHoldTransaction=async f=>f(tx);return createCallbackHoldPort(sameTx);};
 /** Discover is a hint. Every admission is a distinct transaction, and an
  * exception may follow earlier committed admissions. No automatic retry. */
 const discoverAndAdmit=async(arg:unknown)=>{const r=input(arg,['afterEventId','limit']),after=number(r.afterEventId,0,2147483647),limit=number(r.limit,1,100);
  const markers=await inTx(async(tx,active)=>{const v=await createQueuePorts(tx,corpId).discover(after,limit);active();return v;});let count=0;
  for(const m of markers){await inTx(async (tx,active)=>{const admitted=await createQueuePorts(tx,corpId).admit(m.eventId);active();const h=await heldPort(tx).resume(ref(m.eventId));active();
   if(h.decisionId!==admitted.holdId||h.eventKey!==m.eventKey||h.kind!==admitted.sourceKind)return invalid();});count++;}
  return Object.freeze({kind:'admissions' as const,count,nextAfterEventId:markers.length?markers[markers.length-1]!.eventId:after,mayHaveMore:markers.length===limit,authorization:'HOLD' as const});};
 return Object.freeze({
  discoverAndAdmit,
  /** One bounded scheduler tick; it always starts from zero. The return is a
   * snapshot hint, not a watermark, permit or a timer installation. */
  async sweep(arg:unknown){const r=input(arg,['limit']),limit=number(r.limit,1,100);const page=await discoverAndAdmit({afterEventId:0,limit});return Object.freeze({kind:'sweep' as const,count:page.count,mayHaveMore:page.mayHaveMore,authorization:'HOLD' as const});},
  async scan(arg:unknown){const r=input(arg,['limit']),limit=number(r.limit,1,100);return inTx(async(tx,active)=>{const v=await createQueuePorts(tx,corpId).scan(limit);active();return v;});},
  /** Scope binding precedes the claim, including lanes that never resolve a
   * client. An acknowledged or ambiguous old claim never becomes a permit. */
  async work(arg:unknown){const x=input(arg,['eventId','holdId','lane','claimId','leaseSeconds']);const eventId=queuePositive(x.eventId),holdId=queueId(x.holdId),lane=queueLane(x.lane),claimId=queueId(x.claimId),seconds=number(x.leaseSeconds,5,300);
   return inTx(async (tx,active)=>{const h=await heldPort(tx).resume(ref(eventId));active();if(h.decisionId!==holdId)return invalid();const port=createQueuePorts(tx,corpId),claim=await port.claim(holdId,lane,claimId,seconds);active();
    if(claim.kind!=='claimed')return Object.freeze({kind:claim.kind,holdId,lane,authorization:'HOLD' as const});
    if(claim.sourceKind!==h.kind)return invalid();const retryAt=claim.leaseUntil+60;if(!Number.isSafeInteger(retryAt))return invalid();
    let outcome:'WAIT'|'DRAFT_RECORDED'|'TAGS_EMPTY'|'WELCOME_EXPIRED'|'PROJECTION_RECORDED'='WAIT';
    if(lane==='CLIENT_PROJECTION'&&claim.sourceKind==='source_ready'){
     const count=await countChannelForProjection(tx,{holdId,eventId,channelId:h.channelId});active();
     // A replay is historical evidence only. The fixed finish independently
     // checks the completed projection, current pin and live claim in the DB.
     if(count.kind==='recorded'||count.kind==='replay')outcome='PROJECTION_RECORDED';
    }
    if(lane==='WELCOME'&&claim.sourceKind==='source_ready'){
     const material=await readWelcomeMaterial(tx,holdId,contentServer);active();
     if(material.holdId!==holdId||material.corpId!==corpId||material.eventId!==eventId||material.authorization!=='HOLD')return invalid();
     if(material.kind==='ready'){
      if(material.authorHash!==h.authorHash||material.requiresTrustedTransactionVerification!==true)return invalid();
      const plan=await planLiveWelcome(tx,holdId,{inherited:material.inherited,media:material.media});active();outcome=welcomeOutcome(plan,holdId);
     }
    }
    if(lane==='TAGS'&&claim.sourceKind==='source_ready'){
     const resolved=await resolveCallbackRecipient(tx,holdId);active();
     if(resolved.corpId!==corpId||resolved.eventId!==eventId||resolved.holdId!==holdId)return invalid();
     if(resolved.kind==='resolved'){
     const plan=record(await readAndPlanRetainedCallback(tx,{version:1,corpId,eventId,clientId:resolved.clientId}));active();
     if(plan.authorization!=='HOLD'||plan.requiresTrustedTransactionVerification!==true||plan.eventTimeRevisionProven!==false)return invalid();
     if(plan.kind==='candidate'){
      if(plan.decisionId!==holdId)return invalid();const tags=record(plan.tags);
      if(tags.status==='pending'){
       const action=record(tags.action),who=record(action.recipient),provenance=record(action.provenance);
       if(who.clientId!==resolved.clientId||who.externalUserId!==resolved.externalUserId||who.memberId!==resolved.memberUserId||provenance.eventId!==eventId||provenance.corpId!==corpId||provenance.eventKey!==h.eventKey)return invalid();
       const sameTx:CallbackHoldTransaction=async f=>f(tx);const stored=await createCallbackIntentStore(sameTx).store(holdId,tags.action);active();
       if(stored.holdId!==holdId||stored.type!=='AUTO_TAG'||stored.authorization!=='HOLD'||stored.sourceCheck!=='tags_match_author')return invalid();outcome='DRAFT_RECORDED';
      }else if(tags.status==='skipped')outcome='TAGS_EMPTY';else if(tags.status!=='hold')return invalid();
     }else if(plan.kind==='hold'){
      const receipt=record(plan.receipt);if(receipt.decisionId!==holdId)return invalid();
     }else return invalid();
     }
    }
    const finished=await port.finish(holdId,lane,claimId,outcome,outcome==='WAIT'?retryAt:null);active();
    return Object.freeze({kind:outcome==='WAIT'?'waiting' as const:outcome==='TAGS_EMPTY'?'tags_empty' as const:outcome==='PROJECTION_RECORDED'?'projection_recorded' as const:outcome==='WELCOME_EXPIRED'?'welcome_expired' as const:'draft_recorded' as const,holdId,lane,receipt:finished,authorization:'HOLD' as const});
   });},
  /** Explicit retry only; no timer or hidden resubmission. */
  async retry(arg:unknown){const x=input(arg,['eventId','holdId','lane','previousClaimId']);const eventId=queuePositive(x.eventId),holdId=queueId(x.holdId),lane=queueLane(x.lane),previous=queueId(x.previousClaimId);
   return inTx(async(tx,active)=>{const h=await heldPort(tx).resume(ref(eventId));active();if(h.decisionId!==holdId)return invalid();const v=await createQueuePorts(tx,corpId).retry(holdId,lane,previous);active();return v;});}
 });
}
