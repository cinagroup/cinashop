import {sql,type SQL} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import {selectRetainedCallbackSource} from './EnterpriseWechatCallbackRetainedSelector';

type Data=Record<string,unknown>;
const enc=new TextEncoder(),sha=/^[0-9a-f]{64}$/u,uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
function invalid():never{throw Error('callback_retained_source_invalid');}
function copy(v:unknown,depth=0,b={nodes:0,bytes:0}):unknown {
 if(++b.nodes>20000||depth>20||(b.bytes+=2)>262144)return invalid();
 if(typeof v==='string'){if(v.length>65536||/[\u0000\ud800-\udfff]/u.test(v))return invalid();b.bytes+=enc.encode(JSON.stringify(v)).length;}
 else if(typeof v==='number'){if(!Number.isSafeInteger(v))return invalid();b.bytes+=20;}
 else if(v===null||typeof v==='boolean')b.bytes+=5;
 else if(v&&typeof v==='object'){
  if(Array.isArray(v)){if(Object.getPrototypeOf(v)!==Array.prototype||v.length>5000||Reflect.ownKeys(v).length!==v.length+1)return invalid();return Object.freeze(Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!d.enumerable||!('value'in d))return invalid();return copy(d.value,depth+1,b);}));}
  if(![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const out:Data=Object.create(null);
  for(const k of Reflect.ownKeys(v)){if(typeof k!=='string')return invalid();copy(k,depth+1,b);const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return invalid();out[k]=copy(d.value,depth+1,b);}return Object.freeze(out);
 }else return invalid();if(b.bytes>262144)return invalid();return v;
}
function row(v:unknown,keys:readonly string[]):Data{if(!v||typeof v!=='object'||Array.isArray(v))return invalid();const r=v as Data;if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))return invalid();return r;}
function pos(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>2147483647)return invalid();return v;}
function digest(v:unknown):string{if(typeof v!=='string'||!sha.test(v))return invalid();return v;}
function id(v:unknown):string{if(typeof v!=='string'||!uuid.test(v))return invalid();return v;}
async function hash(s:string):Promise<string>{return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),v=>v.toString(16).padStart(2,'0')).join('');}
function freeze<T>(v:T):T{if(v&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v;}
async function one(tx:DbClient,q:SQL):Promise<unknown>{const rows=await tx.execute<{evidence:unknown}>(q);if(!Array.isArray(rows)||rows.length!==1)return invalid();const i=Object.getOwnPropertyDescriptor(rows,'0');if(!i||!('value'in i)||!i.value||typeof i.value!=='object')return invalid();const d=Object.getOwnPropertyDescriptor(i.value,'evidence');if(!d||!('value'in d)||d.value===undefined)return invalid();return copy(d.value);}
const receiptKeys=['version','kind','corpId','eventId','eventKey','channelId','welcome','tags','clientProjection','decisionId','operationId','authorRevision','appliedRevision','authorHash','desiredHash','resultHash','outcomeHash','ownedConfigId','attemptNo'] as const;
const sourceKeys=receiptKeys.slice(10);
const operationKeys=['operationId','corpId','channelId','kind','source','status','everUnknown','attemptCount','authorRevision','desiredRevision','desiredHash','authorHash','payloadHash','resultHash','configFingerprint','credentialFingerprint'] as const;
const bindingKeys=['corpId','channelId','state','ownedConfigId','appliedRevision','appliedHash','appliedResult','appliedResultHash','desiredRevision','configFingerprint','credentialFingerprint'] as const;
const attemptKeys=['operationId','channelId','corpId','attemptNo','leaseToken','phase','outcome','requestHash','receiptHash','receipt','startedAt','dispatchedAt','completedAt','configFingerprint','credentialFingerprint'] as const;
/** Source-only; same physical transaction and trusted DB reader required. No
 * claim on ingress, current member authorization, event-time author, provider,
 * queue, commit, or clientId ownership. Returned tag intent is always HOLD. */
export async function readAndPlanRetainedCallback(tx:DbClient,requestInput:unknown):Promise<unknown>{
 const req=row(copy(requestInput),['version','corpId','eventId','clientId']);
 if(req.version!==1||typeof req.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(req.corpId))return invalid();
 const eventId=pos(req.eventId),clientId=pos(req.clientId),corpId=req.corpId;
 const ref=JSON.stringify({version:1,corpId,eventId});
 const timeout=await one(tx,sql`SELECT pg_catalog.set_config('lock_timeout', CASE WHEN p.setting::bigint BETWEEN 1 AND 1000 THEN p.setting || 'ms' ELSE '1000ms' END,true) AS evidence FROM pg_catalog.pg_settings p WHERE p.name='lock_timeout'`);
 const m=typeof timeout==='string'?/^(\d+)(ms|s)?$/u.exec(timeout):null;const millis=m?Number(m[1])*(m[2]==='s'?1000:1):0;if(!Number.isSafeInteger(millis)||millis<1||millis>1000)return invalid();
 const result=await one(tx,sql`SELECT public.wcb_channel_hold_read_candidate_v1(${ref}::text) AS evidence`);
 if(!result||typeof result!=='object'||Array.isArray(result))return invalid();
 const kind=(result as Data).kind;
 const envelope=kind==='held'?row(result,['version','kind','receipt']):row(result,['version','kind','receipt','recipient','event','source','attempt','operation','binding','authorization']);
 if(envelope.version!==1||!['held','source_ready'].includes(kind as string))return invalid();
 const receipt=row(envelope.receipt,receiptKeys);
 if(receipt.version!==1||receipt.kind!==kind||receipt.corpId!==corpId||receipt.eventId!==eventId||!['pending','expired'].includes(receipt.welcome as string)||receipt.tags!=='pending'||receipt.clientProjection!=='independent')return invalid();
 digest(receipt.eventKey);pos(receipt.channelId);id(receipt.decisionId);
 if(kind==='held') {if(sourceKeys.some(k=>receipt[k]!==null))return invalid();return freeze({kind:'hold',receipt,authorization:'HOLD',requiresTrustedTransactionVerification:true,eventTimeRevisionProven:false});}
 if(envelope.authorization!=='HOLD')return invalid();
 const who=row(envelope.recipient,['externalUserId','memberUserId']);
 if(typeof who.externalUserId!=='string'||!/^[A-Za-z0-9_@.-]{1,64}$/u.test(who.externalUserId)||typeof who.memberUserId!=='string'||!/^[a-z0-9][a-z0-9_@.-]{0,63}$/u.test(who.memberUserId))return invalid();
 const ev=row(envelope.event,['eventTime','sequenceRank','receivedTime','statisticsGeneration','statisticsActivationId']);pos(ev.eventTime);const received=pos(ev.receivedTime);if(received>2147483627||ev.sequenceRank!==10)return invalid();
 if(!((ev.statisticsGeneration===null&&ev.statisticsActivationId===null)||(pos(ev.statisticsGeneration)>0&&typeof ev.statisticsActivationId==='string'&&uuid.test(ev.statisticsActivationId))))return invalid();
 const source=row(envelope.source,['authorText','desiredText','wireText','resultText','outcomeText']);
 const op=row(envelope.operation,operationKeys),binding=row(envelope.binding,bindingKeys),attempt=row(envelope.attempt,attemptKeys);
 if(op.operationId!==receipt.operationId||op.corpId!==corpId||op.channelId!==receipt.channelId||op.authorRevision!==receipt.authorRevision||op.desiredRevision!==receipt.appliedRevision||op.authorHash!==receipt.authorHash||op.desiredHash!==receipt.desiredHash||op.resultHash!==receipt.resultHash||op.attemptCount!==receipt.attemptNo||attempt.receiptHash!==receipt.outcomeHash||binding.ownedConfigId!==receipt.ownedConfigId||binding.appliedRevision!==receipt.appliedRevision||binding.appliedHash!==receipt.desiredHash||binding.appliedResultHash!==receipt.resultHash)return invalid();
 id(op.operationId);pos(op.authorRevision);pos(op.desiredRevision);pos(op.attemptCount);for(const k of ['authorHash','desiredHash','payloadHash','resultHash'])digest(op[k]);digest(receipt.outcomeHash);
 if(typeof source.wireText!=='string'||await hash(source.wireText)!==op.payloadHash)return invalid();
 let desired:unknown;try{desired=JSON.parse(String(source.desiredText));}catch{return invalid();}
 if(!desired||typeof desired!=='object'||Array.isArray(desired)||(desired as Data).wireText!==source.wireText)return invalid();
 const operation={...op,authorText:source.authorText,desiredText:source.desiredText,resultText:source.resultText,outcomeText:source.outcomeText,outcomeHash:receipt.outcomeHash,attempt};
 const selected=await selectRetainedCallbackSource({event:{eventId,eventKey:receipt.eventKey,corpId,receivedTime:received,welcome:receipt.welcome},binding,appliedOperations:[operation]});
 if(selected.kind!=='candidate')return invalid();
 const recipient=freeze({clientId,memberId:who.memberUserId,externalUserId:who.externalUserId});
 const tags=selected.author.label_id;
 let tagResult:unknown;
 if(tags.length>100||tags.some(x=>!/^[-A-Za-z0-9_@.]{1,128}$/u.test(x)))tagResult={status:'hold',reason:'tag_contract_unavailable'};
 else if(!tags.length)tagResult={status:'skipped'};
 else{
  const payload=freeze({add_tag:Object.freeze([...new Set(tags)].sort())}),payloadText=JSON.stringify(payload);
  const [payloadHash,actionKey]=await Promise.all([hash(payloadText),hash(`${selected.provenance.eventKey}\0AUTO_TAG`)]);
  const intentText=JSON.stringify({version:1,type:'AUTO_TAG',provenance:selected.provenance,recipient,actionKey,payloadHash,deadlineTime:null,authorization:'HOLD'});
  const intentHash=await hash(`work-channel-action-intent:v1\0${intentText}`);
  tagResult={status:'pending',action:{type:'AUTO_TAG',provenance:selected.provenance,recipient,payload,payloadText,payloadHash,actionKey,hashScheme:'sha256-js-json-utf8-v1',deadlineTime:null,intentText,intentHash,intentHashScheme:'sha256-domain-js-utf8-v1',authorization:'HOLD',requiresTrustedTransactionVerification:true,eventTimeRevisionProven:false}};
 }
 return freeze({kind:'candidate',decisionId:receipt.decisionId,welcome:receipt.welcome==='expired'?{status:'expired'}:{status:'hold',reason:'welcome_code_unavailable'},tags:tagResult,clientProjection:'independent',hasUnappliedRevision:selected.hasUnappliedRevision,authorization:'HOLD',requiresTrustedTransactionVerification:true,eventTimeRevisionProven:false});
}
