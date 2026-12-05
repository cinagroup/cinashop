/** A finite, pure safety reference for one hold/index lane. This is not a DB,
 * worker, authorization source, native transaction or provider implementation.
 * The caller must construct observations from separately commissioned sources.
 */
export type AttachmentKind = 'image'|'video'|'file'|'miniprogram';
export type Identity = Readonly<{holdId:string;eventId:number;corpId:string;index:number;
  authorHash:string;origin:'inline'|'inherited';sourceHash:string;kind:AttachmentKind;
  sourceRef:string;assetId:string;assetHash:string;credentialGeneration:string}>;
export type Ack = Readonly<{kind:'ACK';type:'image'|'video'|'file';mediaId:string;createdAt:number}>;
export type Outcome = Ack|Readonly<{kind:'UNKNOWN'}>;
type RecordState = Readonly<{requestId:string;identity:Identity;markId:string|null;
  prepareDelivered:boolean;permit:'none'|'issued'|'consumed';outcome:Outcome|null}>;
export type State = Readonly<{record:RecordState|null}>;
type Commit = 'ack'|'lost'|'rollback';
export type Command =
 | Readonly<{type:'prepare';requestId:string;identity:Identity;trustedCurrent:Identity|null;commit:Commit}>
 | Readonly<{type:'mark';requestId:string;markId:string;current:Identity|null;assetHash:string;commit:Commit}>
 | Readonly<{type:'dispatch';requestId:string;markId:string}>
 | Readonly<{type:'finish';requestId:string;markId:string;outcome:Outcome;commit:Commit}>;
export type Reply = 'ready'|'recorded'|'held'|'marked'|'dispatch'|'unknown_commit'|'rolled_back'|'rejected';
export type Result = Readonly<{state:State;reply:Reply}>;
const keys:(keyof Identity)[]=['holdId','eventId','corpId','index','authorHash','origin','sourceHash','kind','sourceRef','assetId','assetHash','credentialGeneration'];
const sha=/^[a-f0-9]{64}$/u;
function identity(v:Identity|null):v is Identity {
 return v!==null&&typeof v==='object'&&Number.isSafeInteger(v.eventId)&&v.eventId>0&&Number.isInteger(v.index)&&v.index>=0&&v.index<=8
  &&typeof v.holdId==='string'&&v.holdId.length>0&&typeof v.corpId==='string'&&v.corpId.length>0
  &&sha.test(v.authorHash)&&sha.test(v.sourceHash)&&sha.test(v.assetHash)
  &&(v.origin==='inline'||v.origin==='inherited')&&(v.origin!=='inline'||v.authorHash===v.sourceHash)
  &&['image','video','file','miniprogram'].includes(v.kind)&&typeof v.sourceRef==='string'&&v.sourceRef.length>0
  &&typeof v.assetId==='string'&&v.assetId.length>0&&typeof v.credentialGeneration==='string'&&v.credentialGeneration.length>0;
}
function same(a:Identity|null,b:Identity|null):boolean{return identity(a)&&identity(b)&&keys.every(k=>a[k]===b[k]);}
function freezeIdentity(v:Identity):Identity {const result={} as Record<string,unknown>;for(const k of keys)result[k]=v[k];return Object.freeze(result) as Identity;}
const result=(state:State,reply:Reply):Result=>Object.freeze({state,reply});
const next=(record:RecordState):State=>Object.freeze({record:Object.freeze(record)});
export const emptyState=():State=>Object.freeze({record:null});
/** commit=lost means transaction persisted but caller did not receive ACK;
 * commit=rollback means it did not persist. prepareDelivered and permit model
 * process-local control flow, not DB evidence; lost ACK cannot grant a permit. */
export function transition(state:State,cmd:Command):Result {
 const r=state.record;
 if(cmd.type==='prepare'){
  if(!identity(cmd.identity)||!same(cmd.identity,cmd.trustedCurrent)||!cmd.requestId)return result(state,'held');
  if(r)return result(state,same(r.identity,cmd.identity)?'recorded':'held');
  if(cmd.commit==='rollback')return result(state,'rolled_back');
  const s=next({requestId:cmd.requestId,identity:freezeIdentity(cmd.identity),markId:null,prepareDelivered:cmd.commit==='ack',permit:'none',outcome:null});
  return result(s,cmd.commit==='lost'?'unknown_commit':'ready');
 }
 if(!r||r.requestId!==cmd.requestId)return result(state,'rejected');
 if(cmd.type==='mark'){
  if(!r.prepareDelivered||r.markId!==null||!cmd.markId)return result(state,'held');
  if(!same(r.identity,cmd.current)||cmd.assetHash!==r.identity.assetHash)return result(state,'held');
  if(cmd.commit==='rollback')return result(state,'rolled_back');
  const s=next({...r,markId:cmd.markId,permit:cmd.commit==='ack'?'issued':'none'});
  return result(s,cmd.commit==='lost'?'unknown_commit':'marked');
 }
 if(r.markId!==cmd.markId)return result(state,'rejected');
 if(cmd.type==='dispatch'){
  if(r.permit!=='issued'||r.outcome!==null)return result(state,'held');
  return result(next({...r,permit:'consumed'}),'dispatch');
 }
 if(r.permit!=='consumed')return result(state,'held');
 const o=cmd.outcome;
 if(o.kind==='ACK'){
  const expected=r.identity.kind==='miniprogram'?'image':r.identity.kind;
  if(o.type!==expected||!o.mediaId||!Number.isSafeInteger(o.createdAt)||o.createdAt<=0||o.createdAt>2147224747)return result(state,'rejected');
 }else if(o.kind!=='UNKNOWN')return result(state,'rejected');
 if(r.outcome!==null)return result(state,JSON.stringify(r.outcome)===JSON.stringify(o)?'recorded':'rejected');
 if(cmd.commit==='rollback')return result(state,'rolled_back');
 const snapshot=Object.freeze({...o});const s=next({...r,outcome:snapshot});
 return result(s,cmd.commit==='lost'?'unknown_commit':'recorded');
}
/** ACK is merely a candidate observation; identity and DB time must be real
 * same-scope observations, separately authorized and rechecked before use. */
export function observe(state:State,current:Identity|null,dbNow:number):Readonly<{kind:'observed';mediaId:string;expiresAt:number}|{kind:'unavailable'}> {
 const r=state.record;
 if(!r||!same(r.identity,current)||!Number.isSafeInteger(dbNow)||dbNow<=0||r.outcome?.kind!=='ACK')return Object.freeze({kind:'unavailable'});
 const expiresAt=r.outcome.createdAt+258900;
 if(dbNow<r.outcome.createdAt||dbNow>=expiresAt)return Object.freeze({kind:'unavailable'});
 return Object.freeze({kind:'observed',mediaId:r.outcome.mediaId,expiresAt});
}
