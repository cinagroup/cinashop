import {sql,type SQL} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import {normalizeEnterpriseWechatWelcomeMessage} from './EnterpriseWechatWelcomeProtocol';
/** Injected trusted worker transaction: one physical transaction, error rollback,
 * COMMIT before resolving, and no hidden retry. Types and mocks prove none of it. */
export type CallbackIntentTransaction=<T>(run:(tx:DbClient)=>Promise<T>)=>Promise<T>;
export interface CallbackIntentReceipt {readonly version:1;readonly kind:'recorded';readonly holdId:string;readonly type:'WELCOME_SEND'|'AUTO_TAG';
 readonly actionKey:string;readonly payloadHash:string;readonly intentHash:string;readonly sourceCheck:'tags_match_author'|'welcome_unverified';readonly authorization:'HOLD'}
type Data=Record<string,unknown>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const sha=/^[a-f0-9]{64}$/u;
const enc=new TextEncoder();
function invalid():never { throw Error('callback_intent_protocol'); }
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
async function transaction<T>(runner:CallbackIntentTransaction,run:(tx:DbClient)=>Promise<T>):Promise<T>{
  let invoked=false,completed=false;let value:T|undefined;
  await runner(async tx=>{if(invoked)return invalid();invoked=true;await tighten(tx);value=await run(tx);completed=true;return value;});
  if(!invoked || !completed)return invalid();return value as T;
}


const actionKeys=['type','provenance','recipient','payload','payloadText','payloadHash','actionKey','hashScheme','deadlineTime','intentText','intentHash','intentHashScheme','authorization','requiresTrustedTransactionVerification','eventTimeRevisionProven'] as const;
const provenanceKeys=['version','eventId','eventKey','corpId','channelId','operationId','appliedRevision','authorRevision','desiredHash','authorHash','resultHash','outcomeHash','attemptNo','ownedConfigId'] as const;
function hash(v:unknown):string{if(typeof v!=='string'||!sha.test(v))return invalid();return v;}
function text(v:unknown):string{if(typeof v!=='string'||enc.encode(v).length>65536)return invalid();return v;}
async function digest(v:string):Promise<string>{const b=await crypto.subtle.digest('SHA-256',enc.encode(v));return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');}
/** All ordinary input, strings and expected receipts are captured before any SHA
 * await. Integrity checks do not authenticate a tenant, recipient or provider. */
export async function prepareCallbackIntent(holdIdInput:string,value:unknown):Promise<Readonly<{holdId:string;intentText:string;payloadText:string;receipt:CallbackIntentReceipt}>>{
 const holdId=id(holdIdInput),a=record(copy(value),actionKeys),p=record(a.provenance,provenanceKeys),r=record(a.recipient,['clientId','memberId','externalUserId']);
 if(!['WELCOME_SEND','AUTO_TAG'].includes(a.type as string)||a.authorization!=='HOLD'||a.requiresTrustedTransactionVerification!==true||a.eventTimeRevisionProven!==false
  ||a.hashScheme!=='sha256-js-json-utf8-v1'||a.intentHashScheme!=='sha256-domain-js-utf8-v1'||p.version!==1)return invalid();
 positive(p.eventId);positive(p.channelId);id(p.operationId);positive(p.attemptNo);corp(p.corpId);
 if(positive(p.authorRevision)>positive(p.appliedRevision)||typeof p.ownedConfigId!=='string'||!/^[A-Za-z0-9_@.-]{1,64}$/u.test(p.ownedConfigId))return invalid();
 for(const k of ['eventKey','desiredHash','authorHash','resultHash','outcomeHash'])hash(p[k]);
 positive(r.clientId);if(typeof r.memberId!=='string'||!/^[a-z0-9][a-z0-9_@.-]{0,63}$/u.test(r.memberId)
  ||typeof r.externalUserId!=='string'||!/^[A-Za-z0-9_@.-]{1,64}$/u.test(r.externalUserId))return invalid();
 if(a.type==='AUTO_TAG'){
  const payload=record(a.payload,['add_tag']),tags=payload.add_tag;
  if(a.deadlineTime!==null||!Array.isArray(tags)||tags.length<1||tags.length>100||tags.some(t=>typeof t!=='string'||!/^[-A-Za-z0-9_@.]{1,128}$/u.test(t))
   ||new Set(tags).size!==tags.length||tags.some((v,i)=>v!==[...tags].sort()[i]))return invalid();
 }else{
  positive(a.deadlineTime);const payload=record(a.payload,['message']);
  if(JSON.stringify(normalizeEnterpriseWechatWelcomeMessage(payload.message))!==JSON.stringify(payload.message))return invalid();
 }
 const payloadText=text(a.payloadText),intentText=text(a.intentText);
 if(payloadText!==JSON.stringify(a.payload))return invalid();
 // Preserve the actual planner's exact property order and JSON bytes. Rebuilt
 // values must be equal, and the raw digest must also agree independently.
 const expectedText=JSON.stringify({version:1,type:a.type,provenance:a.provenance,recipient:a.recipient,actionKey:hash(a.actionKey),payloadHash:hash(a.payloadHash),deadlineTime:a.deadlineTime,authorization:'HOLD'});
 if(intentText!==expectedText)return invalid();
 const receipt=Object.freeze({version:1 as const,kind:'recorded' as const,holdId,type:a.type as CallbackIntentReceipt['type'],
  actionKey:hash(a.actionKey),payloadHash:hash(a.payloadHash),intentHash:hash(a.intentHash),sourceCheck:a.type==='AUTO_TAG'?'tags_match_author' as const:'welcome_unverified' as const,authorization:'HOLD' as const});
 if(await digest(payloadText)!==receipt.payloadHash||await digest(String(p.eventKey)+'\0'+a.type)!==receipt.actionKey
  ||await digest('work-channel-action-intent:v1\0'+intentText)!==receipt.intentHash)return invalid();
 return Object.freeze({holdId,intentText,payloadText,receipt});
}
/** Persist one immutable HOLD intent. No action-outbox insertion, release or
 * provider operation occurs here. Exact SQL replay is storage evidence only;
 * current source expiry/advancement cannot convert it into a new send permit. */
export function createCallbackIntentStore(runner:CallbackIntentTransaction){
 return Object.freeze({async store(holdId:string,action:unknown):Promise<CallbackIntentReceipt>{
  const e=await prepareCallbackIntent(holdId,action);
  return transaction(runner,async tx=>{
   const value=record(await one(tx,sql`SELECT public.wcb_channel_intent_store_candidate_v1(${e.holdId}::uuid,${e.intentText}::text,${e.payloadText}::text) AS evidence`),Object.keys(e.receipt));
   if(Object.entries(e.receipt).some(([k,v])=>value[k]!==v))return invalid();return Object.freeze(value as unknown as CallbackIntentReceipt);
  });
 }});
}
