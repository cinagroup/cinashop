import { sql,type SQL } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
/** Source-only boundary. The runner must use the commissioned fixed worker,
 * one actual physical transaction, error rollback, and COMMIT before resolving.
 * Neither TypeScript nor receipt/txid values can establish these properties. */
export type CallbackHoldTransaction=<T>(run:(tx:DbClient)=>Promise<T>)=>Promise<T>;
export interface CallbackHoldReference { readonly version:1;readonly corpId:string;readonly eventId:number }
export interface CallbackHoldReceipt extends CallbackHoldReference {
 readonly kind:'held'|'source_ready';readonly eventKey:string;readonly channelId:number;
 readonly welcome:'pending'|'expired';readonly tags:'pending';readonly clientProjection:'independent';readonly decisionId:string;
 readonly operationId:string|null;readonly authorRevision:number|null;readonly appliedRevision:number|null;
 readonly authorHash:string|null;readonly desiredHash:string|null;readonly resultHash:string|null;readonly outcomeHash:string|null;
 readonly ownedConfigId:string|null;readonly attemptNo:number|null;
}
export interface CallbackHoldPort { capture(ref:CallbackHoldReference):Promise<CallbackHoldReceipt>;resume(ref:CallbackHoldReference):Promise<CallbackHoldReceipt> }
type Data=Record<string,unknown>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const sha=/^[a-f0-9]{64}$/u;
const enc=new TextEncoder();
function invalid():never { throw Error('callback_hold_protocol'); }
/** Ordinary data only. Active Proxy traps, adapter internals and allocations
 * before JSON parsing are outside this copying guarantee. */
function copy(v:unknown,depth=0,b={nodes:0,bytes:0}):unknown {
  if(++b.nodes>20_000 || depth>20 || (b.bytes+=2)>262_144)return invalid();
  if(typeof v==='string'){
    if(v.length>65_536 || /[\u0000\ud800-\udfff]/u.test(v))return invalid();
    b.bytes+=enc.encode(JSON.stringify(v)).length;
  }else if(typeof v==='number'){
    if(!Number.isSafeInteger(v))return invalid();b.bytes+=20;
  }else if(v===null || typeof v==='boolean')b.bytes+=5;
  else if(v && typeof v==='object'){
    if(Array.isArray(v)){
      if(Object.getPrototypeOf(v)!==Array.prototype || v.length>5_000 || Reflect.ownKeys(v).length!==v.length+1)return invalid();
      return Object.freeze(Array.from({length:v.length},(_,i)=>{
        const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d || !d.enumerable || !('value' in d))return invalid();
        return copy(d.value,depth+1,b);
      }));
    }
    if(![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();
    const o:Data=Object.create(null);
    for(const k of Reflect.ownKeys(v)){
      if(typeof k!=='string')return invalid();copy(k,depth+1,b);
      const d=Object.getOwnPropertyDescriptor(v,k);if(!d || !d.enumerable || !('value' in d))return invalid();
      o[k]=copy(d.value,depth+1,b);
    }
    return Object.freeze(o);
  }else return invalid();
  if(b.bytes>262_144)return invalid();return v;
}
function record(v:unknown,keys:readonly string[]):Data {
  if(!v || typeof v!=='object' || Array.isArray(v))return invalid();
  const r=v as Data;if(Object.keys(r).length!==keys.length || keys.some(k=>!Object.hasOwn(r,k)))return invalid();return r;
}
function positive(v:unknown):number {if(typeof v!=='number' || !Number.isSafeInteger(v) || v<1 || v>2_147_483_647)return invalid();return v;}
function id(v:unknown):string {if(typeof v!=='string' || !uuid.test(v))return invalid();return v;}
function corp(v:unknown):string {if(typeof v!=='string' || !/^[A-Za-z0-9_-]{1,18}$/u.test(v))return invalid();return v;}
async function one(tx:DbClient,q:SQL):Promise<unknown>{
  const rows=await tx.execute<{evidence:unknown}>(q);
  // postgres-js Result subclasses Array and adds metadata: never deep-copy the
  // result container as ordinary user JSON, only its one own evidence value.
  if(!Array.isArray(rows) || rows.length!==1)return invalid();
  const index=Object.getOwnPropertyDescriptor(rows,'0');if(!index || !('value' in index) || !index.value || typeof index.value!=='object')return invalid();
  const d=Object.getOwnPropertyDescriptor(index.value,'evidence');if(!d || !('value' in d) || d.value===undefined)return invalid();return copy(d.value);
}
async function tighten(tx:DbClient):Promise<void>{
  const v=await one(tx,sql`SELECT pg_catalog.set_config('lock_timeout', CASE WHEN p.setting::bigint BETWEEN 1 AND 1000 THEN p.setting || 'ms' ELSE '1000ms' END, true) AS evidence FROM pg_catalog.pg_settings p WHERE p.name='lock_timeout'`);
  const m=typeof v==='string' ? /^(\d+)(ms|s)?$/u.exec(v) : null;const n=m ? Number(m[1])*(m[2]==='s'?1000:1):0;
  if(!Number.isSafeInteger(n) || n<1 || n>1000)return invalid();
}
async function transaction<T>(runner:CallbackHoldTransaction,run:(tx:DbClient)=>Promise<T>):Promise<T>{
  let invoked=false,completed=false;let value:T|undefined;
  await runner(async tx=>{if(invoked)return invalid();invoked=true;await tighten(tx);value=await run(tx);completed=true;return value;});
  if(!invoked || !completed)return invalid();return value as T;
}

const sourceKeys=['operationId','authorRevision','appliedRevision','authorHash','desiredHash','resultHash','outcomeHash','ownedConfigId','attemptNo'] as const;
const receiptKeys=['version','kind','corpId','eventId','eventKey','channelId','welcome','tags','clientProjection','decisionId',...sourceKeys] as const;
function reference(value:unknown):CallbackHoldReference {
 const r=record(copy(value),['version','corpId','eventId']);if(r.version!==1)return invalid();
 return Object.freeze({version:1,corpId:corp(r.corpId),eventId:positive(r.eventId)});
}
function receipt(value:unknown,ref:CallbackHoldReference):CallbackHoldReceipt {
 const r=record(copy(value),receiptKeys);
 if(r.version!==1 || r.corpId!==ref.corpId || r.eventId!==ref.eventId || !['held','source_ready'].includes(r.kind as string)
  || !['pending','expired'].includes(r.welcome as string) || r.tags!=='pending' || r.clientProjection!=='independent'
  || typeof r.eventKey!=='string' || !sha.test(r.eventKey))return invalid();
 positive(r.channelId);id(r.decisionId);
 if(r.kind==='held'){if(sourceKeys.some(k=>r[k]!==null))return invalid();}
 else{
  id(r.operationId);if(positive(r.authorRevision)>positive(r.appliedRevision))return invalid();positive(r.attemptNo);
  for(const k of ['authorHash','desiredHash','resultHash','outcomeHash'])if(typeof r[k]!=='string' || !sha.test(r[k] as string))return invalid();
  if(typeof r.ownedConfigId!=='string' || !/^[A-Za-z0-9_@.-]{1,64}$/u.test(r.ownedConfigId))return invalid();
 }
 return Object.freeze(r as unknown as CallbackHoldReceipt);
}
/** One fixed SQL call per explicit capture/resume. No automatic retry or
 * scheduling, and no readiness to insert/send actions is inferred. A lost
 * COMMIT ACK is unconfirmed; an explicit future resume must consult SQL again.
 * welcome expiry is decided by DB; callers cannot extend it via this API. */
export function createCallbackHoldPort(runner:CallbackHoldTransaction):CallbackHoldPort {
 const capture=async(input:CallbackHoldReference):Promise<CallbackHoldReceipt>=>{
  const ref=reference(input),text=JSON.stringify(ref);
  return transaction(runner,async tx=>receipt(await one(tx,sql`SELECT public.wcb_channel_hold_capture_candidate_v1(${text}::text) AS evidence`),ref));
 };
 const resume=async(input:CallbackHoldReference):Promise<CallbackHoldReceipt>=>{
  const ref=reference(input),text=JSON.stringify(ref);
  return transaction(runner,async tx=>receipt(await one(tx,sql`SELECT public.wcb_channel_hold_resume_candidate_v1(${text}::text) AS evidence`),ref));
 };
 return Object.freeze({capture,resume});
}
