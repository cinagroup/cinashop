import { selectAppliedCallbackSource, type AppliedSelection } from './EnterpriseWechatCallbackAppliedSource';
import { compileChannelWelcome, type SelectedInheritedWelcome, type WelcomeMediaMapping } from './EnterpriseWechatChannelWelcomeCompiler';
import { normalizeEnterpriseWechatWelcomeMessage, type EnterpriseWechatWelcomeMessage } from './EnterpriseWechatWelcomeProtocol';

/** Source-only deterministic transformation. Input is trusted ordinary JSON,
 * supplied by a future authorized service; no data shape or hash proves event,
 * tenant, member, tag, welcome, media ownership or event-time revision. */
type Candidate = Extract<AppliedSelection,{kind:'candidate'}>;
type Provenance = Candidate['provenance'];
type Recipient = Readonly<{clientId:number;memberId:string;externalUserId:string}>;
type Payload = Readonly<{message:EnterpriseWechatWelcomeMessage}> | Readonly<{add_tag:readonly string[]}>;
type Action = Readonly<{type:'WELCOME_SEND'|'AUTO_TAG';provenance:Provenance;recipient:Recipient;
  payload:Payload;payloadText:string;payloadHash:string;actionKey:string;hashScheme:'sha256-js-json-utf8-v1';deadlineTime:number|null;
  intentText:string;intentHash:string;intentHashScheme:'sha256-domain-js-utf8-v1';authorization:'HOLD';
  requiresTrustedTransactionVerification:true;eventTimeRevisionProven:false}>;
type WelcomeResult = Readonly<{status:'pending';action:Action}|{status:'expired'|'skipped'}|{status:'hold';reason:'welcome_code_unavailable'|'welcome_source_unavailable'}>;
type TagResult = Readonly<{status:'pending';action:Action}|{status:'skipped'}|{status:'hold';reason:'tag_contract_unavailable'}>;
export type CallbackActionPlan = Readonly<
 {kind:'hold';reason:'binding_unsettled'|'applied_source_unavailable';welcome:'pending'|'expired';tags:'pending';clientProjection:'independent'} |
 {kind:'candidate';welcome:WelcomeResult;tags:TagResult;clientProjection:'independent';hasUnappliedRevision:boolean;
  requiresTrustedTransactionVerification:true;eventTimeRevisionProven:false} >;
const enc=new TextEncoder(), sha=/^[0-9a-f]{64}$/u;
function invalid():never {throw Error('callback_action_plan_invalid');}
/** Bounded deep copy before selector and digest await. Proxy traps and input
 * parsing/allocation precede this boundary and need an external byte limit. */
function copy(v:unknown,depth=0,b={nodes:0,bytes:0}):any {
 if(++b.nodes>20_000||depth>20||(b.bytes+=2)>262_144)return invalid();
 if(typeof v==='string') {if(v.length>65_536||/[\u0000\ud800-\udfff]/u.test(v))return invalid();b.bytes+=enc.encode(JSON.stringify(v)).length;}
 else if(typeof v==='number') {if(!Number.isSafeInteger(v))return invalid();b.bytes+=20;}
 else if(v===null||typeof v==='boolean') b.bytes+=5;
 else if(v&&typeof v==='object') {
  if(Array.isArray(v)) {
   if(Object.getPrototypeOf(v)!==Array.prototype||v.length>5_000||Reflect.ownKeys(v).length!==v.length+1)return invalid();
   return Object.freeze(Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!d.enumerable||!('value'in d))return invalid();return copy(d.value,depth+1,b);}));
  }
  if(![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();
  const out:Record<string,unknown>=Object.create(null);
  for(const k of Reflect.ownKeys(v)) {if(typeof k!=='string')return invalid();copy(k,depth+1,b);const d=Object.getOwnPropertyDescriptor(v,k);
   if(!d||!d.enumerable||!('value'in d))return invalid();
   // An invalid welcome-only secret must not suppress independent tags. Check
   // the resource limit first and discard its value before any asynchronous work.
   let value=d.value;
   if(depth===0 && k==='welcomeCode' && typeof value==='string') {
    if(value.length>65_536)return invalid();
    if(/[\u0000\ud800-\udfff]/u.test(value))value=null;
   }
   out[k]=copy(value,depth+1,b);}
  return Object.freeze(out);
 } else return invalid();
 if(b.bytes>262_144)return invalid();return v;
}
function row(v:any,keys:readonly string[]):Record<string,any> {
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))return invalid();return v;
}
function positive(v:unknown):number {if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>2_147_483_647)return invalid();return v;}
function recipient(v:unknown):Recipient {
 const r=row(v,['clientId','memberId','externalUserId','customerName']);
 if(typeof r.memberId!=='string'||!/^[a-z0-9][a-z0-9_@.-]{0,63}$/u.test(r.memberId)
  ||typeof r.externalUserId!=='string'||!/^[A-Za-z0-9_@.-]{1,64}$/u.test(r.externalUserId))return invalid();
 return Object.freeze({clientId:positive(r.clientId),memberId:r.memberId,externalUserId:r.externalUserId});
}
function freeze<T>(v:T):T {if(v&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v;}
async function digest(v:string):Promise<string> {
 const b=await crypto.subtle.digest('SHA-256',enc.encode(v));return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
}
/** The fixed 0190 action key uses eventKey UTF-8 + NUL + action type UTF-8.
 * payloadText uses JS JSON.stringify: DB canonical byte equivalence remains an
 * explicit later validation, especially Unicode and JSON escapes. */
async function action(type:'WELCOME_SEND'|'AUTO_TAG',provenance:Provenance,who:Recipient,payload:Payload,deadlineTime:number|null):Promise<Action> {
 const payloadText=JSON.stringify(payload),[payloadHash,actionKey]=await Promise.all([digest(payloadText),digest(`${provenance.eventKey}\0${type}`)]);
 const intentText=JSON.stringify({version:1,type,provenance,recipient:who,actionKey,payloadHash,deadlineTime,authorization:'HOLD'});
 const intentHash=await digest(`work-channel-action-intent:v1\0${intentText}`);
 return freeze({type,provenance,recipient:who,payload,payloadText,payloadHash,actionKey,hashScheme:'sha256-js-json-utf8-v1' as const,deadlineTime,
  intentText,intentHash,intentHashScheme:'sha256-domain-js-utf8-v1' as const,authorization:'HOLD' as const,
  requiresTrustedTransactionVerification:true as const,eventTimeRevisionProven:false as const});
}
/** Single-use code is read only from the frozen copy and is NEVER returned
 * or placed in payload/provenance. */
function codeAvailable(code:unknown):boolean {
 if(typeof code!=='string'||code.length>512)return false;
 const trimmed=code.trim();return trimmed.length>0&&enc.encode(trimmed).length<=512&&!/[\u0000-\u001f\u007f]/u.test(trimmed);
}
export async function planCallbackActions(input:unknown):Promise<CallbackActionPlan> {
 const data=row(copy(input),['selection','recipient','welcomeCode','inherited','media']);
 const who=recipient(data.recipient),name=data.recipient.customerName;
 const selection=await selectAppliedCallbackSource(data.selection);
 if(selection.kind==='hold')return selection;
 const tagValues=selection.author.label_id;
 let tagResult:TagResult;
 if(tagValues.length>100||tagValues.some(x=>!/^[-A-Za-z0-9_@.]{1,128}$/u.test(x)))tagResult=Object.freeze({status:'hold',reason:'tag_contract_unavailable'});
 else if(!tagValues.length)tagResult=Object.freeze({status:'skipped'});
 else {
  const tags=Object.freeze([...new Set(tagValues)].sort());
  tagResult=Object.freeze({status:'pending',action:await action('AUTO_TAG',selection.provenance,who,freeze({add_tag:tags}),null)});
 }
 let welcomeResult:WelcomeResult;
 if(selection.welcome==='expired')welcomeResult=Object.freeze({status:'expired'});
 else if(!codeAvailable(data.welcomeCode))welcomeResult=Object.freeze({status:'hold',reason:'welcome_code_unavailable'});
 else {
  try {
   const compiled=compileChannelWelcome({author:selection.author,customerName:name,
    ...(data.inherited===null?{}:{inherited:data.inherited as SelectedInheritedWelcome}),media:data.media as WelcomeMediaMapping[]});
   if(compiled.kind==='skipped')welcomeResult=Object.freeze({status:'skipped'});
   else {
    // PHP WorkMediaServices::resolvingWelcome drops the link case. Filtering
    // AFTER the real compiler preserves original attachment index mapping.
    const attachments=compiled.message.attachments?.filter(a=>a.msgtype!=='link')??[];
    // PHP empty('0') suppresses a text-only message, but retains that text
    // when at least one surviving attachment makes the message sendable.
    const phpEmptyText=!compiled.message.text?.content || compiled.message.text.content==='0';
    const message=!phpEmptyText || attachments.length
      ? normalizeEnterpriseWechatWelcomeMessage({...(compiled.message.text?{text:compiled.message.text}:{}),...(attachments.length?{attachments}:{})}):null;
    if(!message)welcomeResult=Object.freeze({status:'skipped'});
    else {
     const event=row(data.selection.event,['eventId','eventKey','corpId','state','receivedTime','changeType']);
     const deadline=positive(event.receivedTime)+20;
     welcomeResult=Object.freeze({status:'pending',action:await action('WELCOME_SEND',selection.provenance,who,freeze({message:freeze(message)}),deadline)});
    }
   }
  } catch {welcomeResult=Object.freeze({status:'hold',reason:'welcome_source_unavailable'});}
 }
 if(!sha.test(selection.provenance.eventKey))return invalid();
 return freeze({kind:'candidate',welcome:welcomeResult,tags:tagResult,clientProjection:'independent' as const,
  hasUnappliedRevision:selection.hasUnappliedRevision,requiresTrustedTransactionVerification:true as const,eventTimeRevisionProven:false as const});
}
