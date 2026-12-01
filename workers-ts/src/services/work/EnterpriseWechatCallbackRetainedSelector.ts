import { normalizeChannelCodeAuthor, type ChannelCodeAuthor } from './EnterpriseWechatChannelCodeContract';
import { normalizeContactWayCreate, normalizeContactWayUpdate, readContactWayCreated } from './EnterpriseWechatContactWayProtocol';

type Row = Record<string, unknown>;
const utf8 = new TextEncoder();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const sha = /^[0-9a-f]{64}$/u;
const identifier = /^[A-Za-z0-9_@.-]{1,64}$/u;
function invalid(): never { throw Error('callback_applied_source_invalid'); }
/** Ordinary JSON only. Traps and pre-parsing allocation are outside scope. */
function copy(v:unknown,depth=0,b={nodes:0,bytes:0}):unknown {
  if(++b.nodes>20_000 || depth>20 || (b.bytes+=2)>262_144)return invalid();
  if(typeof v==='string') {
    if(v.length>65_536 || /[\u0000\ud800-\udfff]/u.test(v))return invalid();
    b.bytes+=utf8.encode(JSON.stringify(v)).length;
  } else if(typeof v==='number') { if(!Number.isSafeInteger(v))return invalid(); b.bytes+=20; }
  else if(v===null || typeof v==='boolean') b.bytes+=5;
  else if(v && typeof v==='object') {
    if(Array.isArray(v)) {
      if(Object.getPrototypeOf(v)!==Array.prototype || v.length>5_000 || Reflect.ownKeys(v).length!==v.length+1)return invalid();
      return Object.freeze(Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));
        if(!d || !d.enumerable || !('value' in d))return invalid();return copy(d.value,depth+1,b);}));
    }
    if(![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();
    const out:Row=Object.create(null);
    for(const k of Reflect.ownKeys(v)) {
      if(typeof k!=='string')return invalid();copy(k,depth+1,b);
      const d=Object.getOwnPropertyDescriptor(v,k);if(!d || !d.enumerable || !('value' in d))return invalid();
      out[k]=copy(d.value,depth+1,b);
    }
    return Object.freeze(out);
  } else return invalid();
  if(b.bytes>262_144)return invalid();return v;
}
function row(v:unknown,keys:readonly string[]):Row {
  if(!v || typeof v!=='object' || Array.isArray(v))return invalid();
  const r=v as Row;if(Object.keys(r).length!==keys.length || keys.some(k=>!Object.hasOwn(r,k)))return invalid();return r;
}
function canonical(v:unknown):string {
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(v!==null && typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical((v as Row)[k])).join(',')+'}';
  return JSON.stringify(v);
}
function pos(v:unknown):number {if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>2_147_483_647)return invalid();return v;}
function digestValue(v:unknown):string {if(typeof v!=='string'||!sha.test(v))return invalid();return v;}
function id(v:unknown):string {if(typeof v!=='string'||!uuid.test(v))return invalid();return v;}
async function digest(v:string):Promise<string> {
  const out=await crypto.subtle.digest('SHA-256',utf8.encode(v));return Array.from(new Uint8Array(out),x=>x.toString(16).padStart(2,'0')).join('');
}
function parseText(v:unknown,canonicalRequired:boolean):unknown {
  if(typeof v!=='string'||utf8.encode(v).length>65_536)return invalid();
  let parsed:unknown;try {parsed=copy(JSON.parse(v));}catch{return invalid();}
  if(canonicalRequired ? canonical(parsed)!==v : JSON.stringify(parsed)!==v)return invalid();
  return parsed;
}
export type AppliedSelection = Readonly<
  {kind:'hold';reason:'binding_unsettled'|'applied_source_unavailable';welcome:'pending'|'expired';tags:'pending';clientProjection:'independent'} |
  {kind:'candidate';author:ChannelCodeAuthor;provenance:Readonly<{version:1;eventId:number;eventKey:string;corpId:string;channelId:number;
    operationId:string;appliedRevision:number;authorRevision:number;desiredHash:string;authorHash:string;resultHash:string;outcomeHash:string;attemptNo:number;ownedConfigId:string}>;
   hasUnappliedRevision:boolean;welcome:'pending'|'expired';tags:'pending';clientProjection:'independent';requiresTrustedTransactionVerification:true;eventTimeRevisionProven:false}
>;
/** Retained-event-only revision of selector V4; no original payload, State, ingress proof or event-time revision is reconstructed. Source-only, never authorization or durable queue operation.
 * Caller must supply complete same-tx, all-writer-fenced DB observations, preserve
 * the full applied operation and immutable raw evidence, and atomically persist
 * the returned provenance with each action. Values/hashes do not prove origin. */
export async function selectRetainedCallbackSource(input:unknown):Promise<AppliedSelection> {
  const data=row(copy(input),['event','binding','appliedOperations']);
  const event=row(data.event,['eventId','eventKey','corpId','receivedTime','welcome']);
  const binding=row(data.binding,['corpId','channelId','state','ownedConfigId','appliedRevision','appliedHash','appliedResult','appliedResultHash','desiredRevision','configFingerprint','credentialFingerprint']);
  const eventId=pos(event.eventId),received=pos(event.receivedTime),channel=pos(binding.channelId);
  if(received>2_147_483_627 || typeof event.corpId!=='string' || !/^[A-Za-z0-9_-]{1,18}$/u.test(event.corpId)
    || typeof event.eventKey!=='string' || !sha.test(event.eventKey) || event.corpId!==binding.corpId
    || !['pending','expired'].includes(event.welcome as string) || !Array.isArray(data.appliedOperations))return invalid();
  const welcome=event.welcome as 'pending'|'expired';
  const hold=(reason:'binding_unsettled'|'applied_source_unavailable'):AppliedSelection=>Object.freeze({kind:'hold',reason,welcome,tags:'pending',clientProjection:'independent'});
  if(binding.state!=='ACTIVE' || binding.appliedRevision===0 || binding.ownedConfigId===null)return hold('binding_unsettled');
  const revision=pos(binding.appliedRevision),desiredRevision=pos(binding.desiredRevision);
  if(revision>desiredRevision || typeof binding.ownedConfigId!=='string' || !identifier.test(binding.ownedConfigId))return invalid();
  const appliedHash=digestValue(binding.appliedHash),appliedResultHash=digestValue(binding.appliedResultHash);
  const configFingerprint=digestValue(binding.configFingerprint),credentialFingerprint=digestValue(binding.credentialFingerprint);
  if(data.appliedOperations.length!==1)return hold('applied_source_unavailable');
  const op=row(data.appliedOperations[0],['operationId','corpId','channelId','kind','source','status','authorRevision','desiredRevision','desiredHash','authorHash','payloadHash','authorText','desiredText','resultText','resultHash','outcomeText','outcomeHash','everUnknown','attemptCount','configFingerprint','credentialFingerprint','attempt']);
  if(op.corpId!==event.corpId || op.channelId!==channel || op.status!=='SUCCEEDED' || op.source!=='ADMIN'
    || !['CREATE','UPDATE'].includes(op.kind as string) || op.everUnknown!==false || op.desiredRevision!==revision || op.desiredHash!==appliedHash
    || op.configFingerprint!==configFingerprint || op.credentialFingerprint!==credentialFingerprint
    || op.resultHash!==appliedResultHash)return hold('applied_source_unavailable');
  const operationId=id(op.operationId),authorRevision=pos(op.authorRevision),authorHash=digestValue(op.authorHash),payloadHash=digestValue(op.payloadHash);
  if(authorRevision>revision || (op.kind==='CREATE' && (authorRevision!==1 || revision!==1)))return invalid();
  const authorEnvelope=row(parseText(op.authorText,true),['version','author']);
  const desiredEnvelope=row(parseText(op.desiredText,true),['version','corpId','channelId','desiredRevision','wireText']);
  const result=row(parseText(op.resultText,false),op.kind==='CREATE'?['config_id','qr_code']:['config_id']);
  const attempt=row(op.attempt,['operationId','channelId','corpId','attemptNo','leaseToken','phase','outcome','requestHash','receiptHash','receipt','startedAt','dispatchedAt','completedAt','configFingerprint','credentialFingerprint']);
  const outcome=row(parseText(op.outcomeText,false),['kind','result']);
  const attemptNo=pos(attempt.attemptNo),outcomeHash=digestValue(op.outcomeHash);id(attempt.leaseToken);digestValue(attempt.requestHash);
  const started=pos(attempt.startedAt),dispatched=pos(attempt.dispatchedAt),completed=pos(attempt.completedAt);
  if(dispatched<started || completed<dispatched)return invalid();
  if(attemptNo!==pos(op.attemptCount) || attempt.configFingerprint!==configFingerprint || attempt.credentialFingerprint!==credentialFingerprint
    || attempt.operationId!==operationId || attempt.channelId!==channel || attempt.corpId!==event.corpId || attempt.phase!=='CONTACT_WAY' || attempt.outcome!=='ACKNOWLEDGED' || attempt.receiptHash!==outcomeHash
    || outcome.kind!=='ACKNOWLEDGED' || canonical(outcome.result)!==canonical(result) || canonical(attempt.receipt)!==canonical(outcome)
    || op.outcomeText!==`{\"kind\":\"ACKNOWLEDGED\",\"result\":${op.resultText}}`)return invalid();
  if(authorEnvelope.version!==1 || desiredEnvelope.version!==1 || desiredEnvelope.corpId!==event.corpId
    || desiredEnvelope.channelId!==channel || desiredEnvelope.desiredRevision!==revision || typeof desiredEnvelope.wireText!=='string'
    || result.config_id!==binding.ownedConfigId || canonical(result)!==canonical(binding.appliedResult))return invalid();
  const normalized=normalizeChannelCodeAuthor(authorEnvelope.author);
  if(canonical(normalized)!==canonical(authorEnvelope.author))return invalid();
  const author=copy(normalized) as ChannelCodeAuthor;
  const wireRaw=parseText(desiredEnvelope.wireText,false);
  const wire=op.kind==='CREATE'?normalizeContactWayCreate(wireRaw):normalizeContactWayUpdate(wireRaw);
  if(JSON.stringify(wire)!==desiredEnvelope.wireText || wire.state!==`channelCode-${channel}` || wire.skip_verify!==(author.skip_verify===1)
    || (op.kind==='UPDATE' && (!('config_id' in wire) || wire.config_id!==binding.ownedConfigId)))return invalid();
  if(op.kind==='CREATE')readContactWayCreated({errcode:0,...result});
  const [ah,dh,ph,rh,oh]=await Promise.all([digest(op.authorText as string),digest(op.desiredText as string),digest(desiredEnvelope.wireText),digest(op.resultText as string),digest(op.outcomeText as string)]);
  if(ah!==authorHash || dh!==appliedHash || ph!==payloadHash || rh!==appliedResultHash || oh!==outcomeHash)return invalid();
  const provenance=Object.freeze({version:1 as const,eventId,eventKey:event.eventKey,corpId:event.corpId,channelId:channel,
    operationId,appliedRevision:revision,authorRevision,desiredHash:appliedHash,authorHash,resultHash:appliedResultHash,outcomeHash,attemptNo,ownedConfigId:binding.ownedConfigId});
  return Object.freeze({kind:'candidate',author,provenance,hasUnappliedRevision:desiredRevision>revision,welcome,tags:'pending',clientProjection:'independent',
    requiresTrustedTransactionVerification:true,eventTimeRevisionProven:false});
}
