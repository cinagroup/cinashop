import {sql,type SQL} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import {planCallbackActions} from './EnterpriseWechatCallbackActionPlan';
import {createCallbackIntentStore,type CallbackIntentTransaction} from './EnterpriseWechatCallbackIntentPorts';
type Data=Record<string,unknown>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,sha=/^[0-9a-f]{64}$/u,enc=new TextEncoder();
function invalid():never{throw Error('callback_welcome_live_invalid');}
function copy(v:unknown,depth=0,b={nodes:0,bytes:0}):unknown{
 if(++b.nodes>20000||depth>20||(b.bytes+=2)>262144)return invalid();
 if(typeof v==='string'){if(v.length>65536||/[\u0000\ud800-\udfff]/u.test(v))return invalid();b.bytes+=enc.encode(JSON.stringify(v)).length;}
 else if(typeof v==='number'){if(!Number.isSafeInteger(v))return invalid();b.bytes+=20;}
 else if(v===null||typeof v==='boolean')b.bytes+=5;
 else if(v&&typeof v==='object'){
  if(Array.isArray(v)){if(Object.getPrototypeOf(v)!==Array.prototype||v.length>5000||Reflect.ownKeys(v).length!==v.length+1)return invalid();return Object.freeze(Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!d.enumerable||!('value'in d))return invalid();return copy(d.value,depth+1,b);}));}
  if(![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o:Data=Object.create(null);
  for(const k of Reflect.ownKeys(v)){if(typeof k!=='string')return invalid();copy(k,depth+1,b);const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return invalid();o[k]=copy(d.value,depth+1,b);}return Object.freeze(o);
 }else return invalid();if(b.bytes>262144)return invalid();return v;
}
function row(v:unknown,keys:readonly string[]):Data{if(!v||typeof v!=='object'||Array.isArray(v))return invalid();const r=v as Data;if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))return invalid();return r;}
function pos(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>2147483647)return invalid();return v;}
function canonical(v:unknown):string{if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';if(v!==null&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical((v as Data)[k])).join(',')+'}';return JSON.stringify(v);}
async function one(tx:DbClient,q:SQL):Promise<unknown>{const rows=await tx.execute<{evidence:unknown}>(q);if(!Array.isArray(rows)||rows.length!==1)return invalid();const i=Object.getOwnPropertyDescriptor(rows,'0');if(!i||!('value'in i)||!i.value||typeof i.value!=='object')return invalid();const d=Object.getOwnPropertyDescriptor(i.value,'evidence');if(!d||!('value'in d)||d.value===undefined)return invalid();return copy(d.value);}
const receiptKeys=['version','kind','corpId','eventId','eventKey','channelId','welcome','tags','clientProjection','decisionId','operationId','authorRevision','appliedRevision','authorHash','desiredHash','resultHash','outcomeHash','ownedConfigId','attemptNo'] as const;
const opKeys=['operationId','corpId','channelId','kind','source','status','everUnknown','attemptCount','authorRevision','desiredRevision','desiredHash','authorHash','payloadHash','resultHash','configFingerprint','credentialFingerprint'] as const;
const bindingKeys=['corpId','channelId','state','ownedConfigId','appliedRevision','appliedHash','appliedResult','appliedResultHash','desiredRevision','configFingerprint','credentialFingerprint'] as const;
const attemptKeys=['operationId','channelId','corpId','attemptNo','leaseToken','phase','outcome','requestHash','receiptHash','receipt','startedAt','dispatchedAt','completedAt','configFingerprint','credentialFingerprint'] as const;
/** Input contains only holdId plus trusted server-selected material observations.
 * The code remains local to this function/planner: never a returned field, hash,
 * log, durable intent, or provider argument. Same physical transaction and the
 * authenticity/material ownership of all trusted inputs remain unproven. A
 * draft_recorded receipt may be historical exact replay: it proves neither a
 * fresh insert nor validity at the time this function returns. */
export async function planLiveWelcome(tx:DbClient,holdId:string,materialInput:unknown):Promise<unknown>{
 if(!tx||typeof tx.execute!=='function'||typeof holdId!=='string'||!uuid.test(holdId))return invalid();
 const material=row(copy(materialInput),['inherited','media']);
 const raw=await one(tx,sql`SELECT public.wcb_channel_welcome_live_candidate_v1(${holdId}::uuid) AS evidence`);
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return invalid();const kind=(raw as Data).kind;
 if(kind==='unavailable'){
  const v=row(raw,['version','kind','holdId','corpId','eventId','reason','authorization']);
  if(v.version!==1||v.holdId!==holdId||typeof v.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(v.corpId)||!['source_held','client_unavailable','expired','redacted','missing'].includes(v.reason as string)||v.authorization!=='HOLD')return invalid();pos(v.eventId);
  return Object.freeze({kind:'unavailable',reason:v.reason,holdId,authorization:'HOLD'});
 }
 const live=row(raw,['version','kind','holdId','corpId','eventId','eventKey','stateToken','changeType','receivedTime','dbNow','recipient','customerName','receipt','code','authorization']);
 if(live.version!==1||live.kind!=='live'||live.holdId!==holdId||live.authorization!=='HOLD'||typeof live.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(live.corpId)||typeof live.eventKey!=='string'||!sha.test(live.eventKey)||typeof live.stateToken!=='string'||live.changeType!=='add_external_contact'||typeof live.customerName!=='string'||typeof live.code!=='string')return invalid();
 const eventId=pos(live.eventId),received=pos(live.receivedTime),now=pos(live.dbNow);if(received>2147483627||now<received||now>=received+20)return invalid();
 const recipient=row(live.recipient,['version','kind','holdId','corpId','eventId','clientId','externalUserId','memberUserId','authorization','requiresTrustedTransactionVerification']);
 if(recipient.version!==1||recipient.kind!=='resolved'||recipient.holdId!==holdId||recipient.corpId!==live.corpId||recipient.eventId!==eventId||recipient.authorization!=='HOLD'||recipient.requiresTrustedTransactionVerification!==true)return invalid();
 pos(recipient.clientId);if(typeof recipient.externalUserId!=='string'||!/^[A-Za-z0-9_@.-]{1,64}$/u.test(recipient.externalUserId)||typeof recipient.memberUserId!=='string'||!/^[a-z0-9][a-z0-9_@.-]{0,63}$/u.test(recipient.memberUserId))return invalid();
 const receipt=row(live.receipt,receiptKeys);if(receipt.kind!=='source_ready'||receipt.decisionId!==holdId||receipt.eventKey!==live.eventKey||receipt.corpId!==live.corpId||receipt.eventId!==eventId||receipt.welcome!=='pending'||live.stateToken!==`channelCode-${pos(receipt.channelId)}`)return invalid();
 const ref=JSON.stringify({version:1,corpId:live.corpId,eventId});
 const envelope=row(await one(tx,sql`SELECT public.wcb_channel_hold_read_candidate_v1(${ref}::text) AS evidence`),['version','kind','receipt','recipient','event','source','attempt','operation','binding','authorization']);
 if(envelope.version!==1||envelope.kind!=='source_ready'||envelope.authorization!=='HOLD'||canonical(row(envelope.receipt,receiptKeys))!==canonical(receipt))return invalid();
 const who=row(envelope.recipient,['externalUserId','memberUserId']);if(who.externalUserId!==recipient.externalUserId||who.memberUserId!==recipient.memberUserId)return invalid();
 const event=row(envelope.event,['eventTime','sequenceRank','receivedTime','statisticsGeneration','statisticsActivationId']);if(event.receivedTime!==received||event.sequenceRank!==10)return invalid();
 const source=row(envelope.source,['authorText','desiredText','wireText','resultText','outcomeText']),op=row(envelope.operation,opKeys),binding=row(envelope.binding,bindingKeys),attempt=row(envelope.attempt,attemptKeys);
 if(op.operationId!==receipt.operationId||op.authorRevision!==receipt.authorRevision||op.desiredRevision!==receipt.appliedRevision||op.authorHash!==receipt.authorHash||op.desiredHash!==receipt.desiredHash||op.resultHash!==receipt.resultHash||op.attemptCount!==receipt.attemptNo||attempt.receiptHash!==receipt.outcomeHash||binding.ownedConfigId!==receipt.ownedConfigId)return invalid();
 let desired:unknown;try{desired=JSON.parse(String(source.desiredText));}catch{return invalid();}if(!desired||typeof desired!=='object'||Array.isArray(desired)||(desired as Data).wireText!==source.wireText)return invalid();
 const operation={...op,authorText:source.authorText,desiredText:source.desiredText,resultText:source.resultText,outcomeText:source.outcomeText,outcomeHash:receipt.outcomeHash,attempt};
 const selection={event:{eventId,eventKey:live.eventKey,corpId:live.corpId,state:live.stateToken,receivedTime:received,changeType:live.changeType},binding,appliedOperations:[operation],now};
 const plan=await planCallbackActions({selection,recipient:{clientId:recipient.clientId,externalUserId:recipient.externalUserId,memberId:recipient.memberUserId,customerName:live.customerName},welcomeCode:live.code,inherited:material.inherited,media:material.media});
 if(plan.kind!=='candidate'||plan.requiresTrustedTransactionVerification!==true||plan.eventTimeRevisionProven!==false)return invalid();
 if(plan.welcome.status!=='pending')return Object.freeze({kind:'unavailable',reason:plan.welcome.status==='hold'?plan.welcome.reason:plan.welcome.status,holdId,authorization:'HOLD'});
 const actionText=JSON.stringify(plan.welcome.action),escapedCode=JSON.stringify(live.code).slice(1,-1);
 if(actionText.includes(live.code)||actionText.includes(escapedCode))return invalid();
 const sameTx:CallbackIntentTransaction=async fn=>fn(tx);const result=await createCallbackIntentStore(sameTx).store(holdId,plan.welcome.action);
 if(result.holdId!==holdId||result.type!=='WELCOME_SEND'||result.authorization!=='HOLD'||result.sourceCheck!=='welcome_unverified')return invalid();
 return Object.freeze({kind:'draft_recorded',holdId,receipt:result,authorization:'HOLD',requiresTrustedTransactionVerification:true,eventTimeRevisionProven:false});
}
