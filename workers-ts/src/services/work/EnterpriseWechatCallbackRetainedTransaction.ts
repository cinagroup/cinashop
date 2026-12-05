import type {DbClient} from '@/lib/di';
import {createCallbackHoldPort, type CallbackHoldTransaction} from './EnterpriseWechatCallbackHoldPorts';
import {readAndPlanRetainedCallback} from './EnterpriseWechatCallbackRetainedFlow';
import {createCallbackIntentStore} from './EnterpriseWechatCallbackIntentPorts';

/** The runner is trusted to use one actual physical transaction, roll back on
 * callback errors, commit exactly once and resolve only after COMMIT. This
 * module cannot prove those properties or the trust/identity of the clientId. */
export type RetainedTransactionRunner=<T>(run:(tx:DbClient)=>Promise<T>)=>Promise<T>;
export interface RetainedTransactionRequest {readonly version:1;readonly corpId:string;readonly eventId:number;readonly clientId:number;readonly captureFirst:boolean}
type Data=Record<string,unknown>;
function invalid():never{throw Error('callback_retained_transaction_invalid');}
function record(v:unknown):Data{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();return v as Data;}
function property(v:Data,k:string):unknown{const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return invalid();return d.value;}
function pos(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>2147483647)return invalid();return v;}
function request(v:unknown):RetainedTransactionRequest{
 const r=record(v),keys=['version','corpId','eventId','clientId','captureFirst'];
 if(Reflect.ownKeys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))return invalid();
 const version=property(r,'version'),corpId=property(r,'corpId'),eventId=property(r,'eventId'),clientId=property(r,'clientId'),captureFirst=property(r,'captureFirst');
 if(version!==1||typeof corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(corpId)||typeof captureFirst!=='boolean')return invalid();
 return Object.freeze({version:1,corpId,eventId:pos(eventId),clientId:pos(clientId),captureFirst});
}
/** These are HOLD observations. None authorizes provider dispatch or establishes
 * that this transaction committed, source was fresh at commit, or all writers
 * obeyed a common lock order. No automatic retries or network calls occur. */
export function createRetainedCallbackTransaction(runner:RetainedTransactionRunner){
 if(typeof runner!=='function')return invalid();
 return Object.freeze({async process(input:unknown):Promise<unknown>{
  const req=request(input);let invoked=false,completed=false,closed=false,violated=false;let result:unknown;
  try { await runner(async tx=>{
   if(closed||invoked){violated=true;return invalid();}invoked=true;
   if(!tx||typeof tx.execute!=='function')return invalid();
   const active=():void=>{if(closed||violated)invalid();};
   // These adapters invoke the unchanged 211 modules on precisely the same
   // object. They do not open, commit, retry, or certify a physical connection.
   const sameTx:CallbackHoldTransaction=async fn=>fn(tx);
   const ref=Object.freeze({version:1 as const,corpId:req.corpId,eventId:req.eventId});
   const initial=req.captureFirst?await createCallbackHoldPort(sameTx).capture(ref):null;
   active();
   const plan=record(await readAndPlanRetainedCallback(tx,{...ref,clientId:req.clientId}));
   active();
   if(plan.authorization!=='HOLD'||plan.requiresTrustedTransactionVerification!==true||plan.eventTimeRevisionProven!==false)return invalid();
   if(plan.kind==='hold'){
    const receipt=record(plan.receipt),holdId=property(receipt,'decisionId');
    if(typeof holdId!=='string'||(initial!==null&&(initial.decisionId!==holdId||initial.kind!=='held')))return invalid();
    result=Object.freeze({kind:'source_hold',holdId,receipt:plan.receipt,authorization:'HOLD',requiresTrustedTransactionVerification:true,eventTimeRevisionProven:false});
   }else if(plan.kind==='candidate'){
    const holdId=plan.decisionId;if(typeof holdId!=='string'||(initial!==null&&(initial.decisionId!==holdId||initial.kind!=='source_ready')))return invalid();
    const tags=record(plan.tags),welcome=plan.welcome;
    if(tags.status==='pending'){
     active();
     const stored=await createCallbackIntentStore(sameTx).store(holdId,tags.action);
     active();
     if(stored.holdId!==holdId||stored.type!=='AUTO_TAG'||stored.authorization!=='HOLD'||stored.sourceCheck!=='tags_match_author')return invalid();
     result=Object.freeze({kind:'intent_recorded',holdId,receipt:stored,welcome,authorization:'HOLD',requiresTrustedTransactionVerification:true,eventTimeRevisionProven:false});
    }else if(tags.status==='hold'||tags.status==='skipped'){
     result=Object.freeze({kind:tags.status==='hold'?'tag_hold':'tags_skipped',holdId,tags,welcome,authorization:'HOLD',requiresTrustedTransactionVerification:true,eventTimeRevisionProven:false});
    }else return invalid();
   }else return invalid();
   active();completed=true;return result;
  }); } finally { closed=true; }
  if(!invoked||!completed||violated)return invalid();return result;
 }});
}

/** Use the supplied purpose database's real transaction entry point. The copied
 * 211 ports use only execute, although their parameter is typed DbClient.
 * Drizzle's transaction object lacks $client: the cast is type-only and does
 * not add a client or prove connection, role, profile, or commit semantics. */
export function createRetainedCallbackWorker(db:Pick<DbClient,'transaction'>){
 if(!db||typeof db.transaction!=='function')return invalid();
 const runner:RetainedTransactionRunner=async <T>(run:(tx:DbClient)=>Promise<T>):Promise<T> =>
  db.transaction<T>(async tx=>run(tx as unknown as DbClient),{isolationLevel:'read committed',accessMode:'read write'});
 return createRetainedCallbackTransaction(runner);
}
