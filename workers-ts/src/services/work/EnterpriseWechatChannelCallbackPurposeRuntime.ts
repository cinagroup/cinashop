import {sql} from 'drizzle-orm';
import type {MediaContentServer} from './EnterpriseWechatMediaContent';
import {withTx,type Container,type DbClient} from '@/lib/di';
import {assertWorkPurposeDatabaseTarget,captureWorkPurposeDatabaseTarget,createWorkPurposeDatabaseSession,type WorkPurposeDatabaseBindings} from './EnterpriseWechatPurposeDatabase';
import {createCallbackQueueWorker} from './EnterpriseWechatCallbackQueueWorker';
import {createMarkerAttentionWorker} from './EnterpriseWechatMarkerAttention';

interface Context {readonly version:1;readonly kind:'registered';readonly corpId:string;readonly authorization:'HOLD'}
function fail():never{throw Error('channel_callback_purpose_protocol');}
function record(v:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();
 if(Reflect.ownKeys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))return fail();
 const out:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return fail();out[k]=d.value;}return out;
}
/** Queue inputs are flat JSON scalars. Capture them before the first await;
 * subsequent worker validation enforces the method-specific exact keys. */
function snapshot(v:unknown):Readonly<Record<string,unknown>>{
 if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();
 const keys=Reflect.ownKeys(v);if(keys.length>8)return fail();const out:Record<string,unknown>=Object.create(null);
 for(const k of keys){if(typeof k!=='string'||k.length>64)return fail();const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return fail();const x=d.value;
  if(x!==null&&typeof x!=='boolean'&&typeof x!=='string'&&typeof x!=='number')return fail();if(typeof x==='string'&&x.length>2048)return fail();out[k]=x;}
 return Object.freeze(out);
}
async function context(db:Pick<DbClient,'execute'>):Promise<Context>{
 const rows=await db.execute<{result:unknown}>(sql`SELECT public.wcb_channel_purpose_context_candidate_v1() AS result`);
 if(!Array.isArray(rows)||rows.length!==1)return fail();const item=Object.getOwnPropertyDescriptor(rows,'0');if(!item||!('value'in item))return fail();
 const row=record(item.value,['result']),v=record(row.result,['version','kind','corpId','authorization']);
 if(v.version!==1||v.kind!=='registered'||v.authorization!=='HOLD'||typeof v.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(v.corpId))return fail();
 return Object.freeze({version:1,kind:'registered',corpId:v.corpId,authorization:'HOLD'});
}
export interface ChannelCallbackPurposeRuntime {
 sweep(input:unknown):Promise<unknown>;
 discoverAndAdmit(input:unknown):Promise<unknown>;
 scan(input:unknown):Promise<unknown>;
 work(input:unknown):Promise<unknown>;
 retry(input:unknown):Promise<unknown>;
 sweepMarkers(input:unknown):Promise<unknown>;
 retryMarker(input:unknown):Promise<unknown>;
}
/** Uncommissioned source candidate. Scope is read from a registered purpose
 * SQL function, never a caller argument. Main's challenge covers admission
 * only; subsequent connection identity/physical transaction and all-writer
 * locks require native commissioning. This API never sends to a provider. */
export async function withChannelCallbackPurposeRuntime<T>(container:Container,env:WorkPurposeDatabaseBindings&Partial<Pick<MediaContentServer,'ASSETS_BUCKET'>>,
 action:(runtime:ChannelCallbackPurposeRuntime)=>Promise<T>,assetOrigin?:string):Promise<T>{
 let session:ReturnType<typeof createWorkPurposeDatabaseSession>|undefined,active=true,failed=false,pending:Promise<unknown>|undefined;
 try{
  session=await withTx(container,async tx=>{const target=await captureWorkPurposeDatabaseTarget(tx);const owned=createWorkPurposeDatabaseSession(env,'channel_callback');session=owned;await assertWorkPurposeDatabaseTarget(owned.db,target);return owned;});
  const db=session.db,registered=await context(db);
  if(assetOrigin!==undefined&&(!env.ASSETS_BUCKET||typeof env.ASSETS_BUCKET.get!=='function'))return fail();
  const contentServer=assetOrigin===undefined?undefined:{ASSETS_BUCKET:env.ASSETS_BUCKET!,assetOrigin};
  // Both worker factories use this transaction wrapper. Recheck the registered
  // scope inside each real transaction callback, before any worker statement.
  // It cannot prove driver stickiness, COMMIT ACK, or the server after reconnect.
  const scopeDb={transaction:async <V>(fn:(tx:DbClient)=>Promise<V>,config:{isolationLevel:'read committed';accessMode:'read write'}):Promise<V>=>{
   let open=true,started=false,completed=false,violated=false,result:V|undefined;
   try{await db.transaction(async raw=>{if(!open||started){violated=true;return fail();}started=true;const tx=raw as unknown as DbClient;
    const current=await context(tx);if(!open||violated||current.corpId!==registered.corpId)return fail();result=await fn(tx);if(!open||violated)return fail();completed=true;return result;
   },config);}finally{open=false;}if(!started||!completed||violated)return fail();return result as V;
  }} as unknown as Pick<DbClient,'transaction'>;
  const worker=createCallbackQueueWorker(scopeDb,registered.corpId,contentServer),markerWorker=createMarkerAttentionWorker(scopeDb);
  const guard=<V>(operation:()=>Promise<V>):Promise<V>=>{
   if(!active||pending||failed)return Promise.reject(Error('channel_callback_closed_or_busy'));
   const p=Promise.resolve().then(async()=>{const latest=await context(db);if(latest.corpId!==registered.corpId)return fail();return operation();});pending=p;
   void p.then(()=>{if(pending===p)pending=undefined;},()=>{failed=true;if(pending===p)pending=undefined;});return p;
  };
  const guardInput=<V>(input:unknown,operation:(captured:Readonly<Record<string,unknown>>)=>Promise<V>):Promise<V>=>{let captured:Readonly<Record<string,unknown>>;try{captured=snapshot(input);}catch{return Promise.reject(Error('channel_callback_purpose_protocol'));}return guard(()=>operation(captured));};
  const runtime=Object.freeze<ChannelCallbackPurposeRuntime>({sweep:x=>guardInput(x,y=>worker.sweep(y)),discoverAndAdmit:x=>guardInput(x,y=>worker.discoverAndAdmit(y)),scan:x=>guardInput(x,y=>worker.scan(y)),work:x=>guardInput(x,y=>worker.work(y)),retry:x=>guardInput(x,y=>worker.retry(y)),sweepMarkers:x=>guardInput(x,y=>{if(Reflect.ownKeys(y).length!==1||!Object.hasOwn(y,'limit'))return Promise.reject(Error('channel_callback_purpose_protocol'));return markerWorker.sweep(y.limit);}),retryMarker:x=>guardInput(x,y=>markerWorker.retry(y))});
  const value=await action(runtime);active=false;
  if(pending){try{await pending;}catch{failed=true;}throw Error('channel_callback_detached_operation');}
  if(failed)throw Error('channel_callback_operation_failed');return value;
 }catch{throw Error('enterprise_wechat_channel_callback_unavailable');}
 finally{
  active=false;if(pending)try{await pending;}catch{failed=true;}
  if(session)try{await session.close();}catch{throw Error('enterprise_wechat_channel_callback_close_failed');}
 }
}
