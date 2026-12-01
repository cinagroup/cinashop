import {sql,type SQL} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import {createQueuePorts,prepareQueueTx,queueCorp,queueId,queuePositive} from './EnterpriseWechatCallbackQueuePorts';
type Data=Record<string,unknown>;
const invalid=():never=>{throw Error('marker_attention_protocol');};
function record(value:unknown,keys:readonly string[]):Data {
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return invalid();
 if(Reflect.ownKeys(value).length!==keys.length)return invalid();const out:Data=Object.create(null);
 for(const k of keys){const d=Object.getOwnPropertyDescriptor(value,k);if(!d||!d.enumerable||!('value'in d))return invalid();out[k]=d.value;}
 return Object.freeze(out);
}
async function one(tx:DbClient,q:SQL):Promise<unknown> {
 const rows=await tx.execute<{evidence:unknown}>(q);
 if(!Array.isArray(rows)||rows.length!==1)return invalid();const index=Object.getOwnPropertyDescriptor(rows,'0');
 if(!index||!('value'in index)||!index.value||typeof index.value!=='object')return invalid();
 const d=Object.getOwnPropertyDescriptor(index.value,'evidence');if(!d||!d.enumerable||!('value'in d))return invalid();return d.value;
}
async function scope(tx:DbClient):Promise<string> {
 const r=record(await one(tx,sql`SELECT public.wcb_channel_purpose_context_candidate_v1() AS evidence`),['version','kind','corpId','authorization']);
 if(r.version!==1||r.kind!=='registered'||r.authorization!=='HOLD')return invalid();return queueCorp(r.corpId);
}
const receiptKeys=['version','kind','corpId','eventId','eventKey','holdId','attentionId','authorization'] as const;
const sha=/^[0-9a-f]{64}$/u;
/** All database work is on the actual DbClient.transaction callback. The API
 * cannot establish physical connection/rollback/COMMIT ACK or commissioned
 * identity. A rejected callback result does not cancel already in-flight SQL. */
export function createMarkerAttentionWorker(db:Pick<DbClient,'transaction'>) {
 if(!db||typeof db.transaction!=='function')return invalid();
 async function run<T>(fn:(tx:DbClient,corp:string,active:()=>void)=>Promise<T>):Promise<T> {
  let invoked=false,completed=false,closed=false,violated=false,result:T|undefined;
  try {await db.transaction(async raw=>{
   if(closed||invoked){violated=true;return invalid();}invoked=true;const tx=raw as unknown as DbClient;
   const active=()=>{if(closed||violated)return invalid();};await prepareQueueTx(tx);active();
   const guarded=new Proxy(tx,{get(target,key){const value=Reflect.get(target,key,target);if(key==='execute'&&typeof value==='function')return (...args:unknown[])=>{active();return Reflect.apply(value,target,args);};return typeof value==='function'?value.bind(target):value;}});
   const corp=await scope(guarded);active();result=await fn(guarded,corp,active);active();completed=true;return result;
  },{isolationLevel:'read committed',accessMode:'read write'});}finally{closed=true;}
  if(!invoked||!completed||violated)return invalid();return result as T;
 }
 return Object.freeze({
  /** One bounded tick from zero; each admission/attention is a separate commit.
   * Only the database's check_violation handler can produce attention. There is
   * no JS error classification, fallback write, hidden retry or provider I/O. */
  async sweep(limitInput:unknown) {
   if(typeof limitInput!=='number'||!Number.isSafeInteger(limitInput)||limitInput<1||limitInput>100)return invalid();const limit=limitInput;
   const page=await run(async(tx,corp,active)=>{const markers=await createQueuePorts(tx,corp).discover(0,limit);active();return Object.freeze({corp,markers});});
   const outcomes:Readonly<Data>[]=[];
   for(const marker of page.markers) {
    const requestId=crypto.randomUUID();
    const outcome=await run(async(tx,corp,active)=>{
     if(corp!==page.corp)return invalid();const ref=JSON.stringify({version:1,corpId:corp,eventId:marker.eventId});
     const r=record(await one(tx,sql`SELECT public.wcb_marker_admit_isolated_candidate_v1(${ref}::text,${requestId}::uuid) AS evidence`),receiptKeys);active();
     if(r.version!==1||r.authorization!=='HOLD'||r.corpId!==corp||r.eventId!==marker.eventId||r.eventKey!==marker.eventKey)return invalid();
     if(r.kind==='admitted'||r.kind==='job_exists'){queueId(r.holdId);if(r.attentionId!==null)return invalid();}
     else if(r.kind==='attention'||r.kind==='already_attention'){queueId(r.attentionId);if(r.holdId!==null||r.kind==='attention'&&r.attentionId!==requestId)return invalid();}
     else return invalid();return r;
    });outcomes.push(outcome);
   }
   return Object.freeze({kind:'swept' as const,corpId:page.corp,outcomes:Object.freeze(outcomes),mayHaveMore:page.markers.length===limit,authorization:'HOLD' as const});
  },
  /** Explicit internal retry request, not approval or immediate resubmission.
   * The caller retains retryId for an explicit recovery/readback protocol. */
  async retry(input:unknown) {
   const x=record(input,['attentionId','retryId']),attentionId=queueId(x.attentionId),retryId=queueId(x.retryId);
   return run(async(tx,corp,active)=>{
    const r=record(await one(tx,sql`SELECT public.wcb_marker_retry_candidate_v1(${attentionId}::uuid,${retryId}::uuid) AS evidence`),['version','kind','corpId','eventId','eventKey','attentionId','retryId','authorization']);active();
    if(r.version!==1||r.kind!=='retry_requested'||r.corpId!==corp||r.attentionId!==attentionId||r.retryId!==retryId||r.authorization!=='HOLD'||typeof r.eventKey!=='string'||!sha.test(r.eventKey))return invalid();queuePositive(r.eventId);return r;
   });
  }
 });
}
