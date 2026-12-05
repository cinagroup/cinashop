import { enterpriseWechatTemporaryMediaExpiresAt, normalizeEnterpriseWechatTemporaryMedia, type EnterpriseWechatTemporaryMediaType } from './EnterpriseWechatMediaProtocol';
import type { EnterpriseWechatProviderClient } from './EnterpriseWechatProviderClient';

/** All dependencies are fixed server-owned capabilities, never HTTP input.
 * They must be implemented by commissioned purpose transaction/asset/credential
 * services. The interfaces and source-only SQL design do not prove authority. */
type Kind = 'image' | 'video' | 'file' | 'miniprogram';
type Source = Readonly<{ kind:'ready'; requestId:string; holdId:string; eventId:number; corpId:string;
  origin:'inline'|'inherited'; sourceSnapshotHash:string; authorHash:string; attachmentIndex:number;
  attachmentKind:Kind; sourceRef:string; assetId:string; assetHash:string; credentialGeneration:string }>;
type Held = Readonly<{kind:'hold';holdId:string;attachmentIndex:number}>;
type Recorded = Readonly<{kind:'recorded';holdId:string;attachmentIndex:number;requestId:string}>;
type Marked = Readonly<{kind:'marked';requestId:string;markId:string}>;
type Asset = Readonly<{filename:string;contentType:string;bytes:Uint8Array}>;
export interface MediaLifecycleTransactions {
  /** Resolves only after COMMIT ACK; same original request is replay-only. */
  prepare(holdId:string,index:number):Promise<unknown>;
  /** Single-use committed mark, revalidating source+asset+credential and all locks. */
  mark(source:Source, assetHash:string):Promise<unknown>;
  /** Historical outcome write; SQL independently checks marker/source and DB time. */
  finish(source:Source, mark:Marked, outcome:unknown):Promise<unknown>;
}
export interface MediaServerDependencies {
  readonly transactions:MediaLifecycleTransactions;
  readonly readApprovedAsset:(source:Source)=>Promise<Asset>;
  readonly providerFor:(corpId:string,credentialGeneration:string)=>Promise<Pick<EnterpriseWechatProviderClient,'uploadTemporaryMedia'>>;
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const hash=/^[0-9a-f]{64}$/u, corp=/^[A-Za-z0-9_-]{1,18}$/u, id=/^[A-Za-z0-9_@.-]{1,512}$/u;
function fail():never { throw Error('welcome_media_lifecycle_invalid'); }
function record(value:unknown, keys:readonly string[]):Record<string,unknown> {
 if (!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value))) return fail();
 const out:Record<string,unknown>=Object.create(null);
 if(Reflect.ownKeys(value).length!==keys.length) return fail();
 for(const k of keys){const d=Object.getOwnPropertyDescriptor(value,k);if(!d||!d.enumerable||!('value' in d))return fail();out[k]=d.value;}
 return out;
}
function indexValue(v:unknown):v is number {return typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8;}
function positive(v:unknown):v is number {return typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<=2147483647;}
function str(v:unknown,re:RegExp):v is string {return typeof v==='string'&&re.test(v);}
function small(v:unknown,max:number):v is string {return typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(v);}
function prepared(v:unknown,holdId:string,index:number):Source|Held|Recorded {
 const d=Object.getOwnPropertyDescriptor(v as object,'kind');if(!d||!('value' in d))return fail();
 if(d.value==='hold'||d.value==='recorded'){
  const keys=d.value==='hold'?['kind','holdId','attachmentIndex']:['kind','holdId','attachmentIndex','requestId'];
  const o=record(v,keys);if(o.holdId!==holdId||o.attachmentIndex!==index||(d.value==='recorded'&&!str(o.requestId,uuid)))return fail();
  return Object.freeze(o) as unknown as Held|Recorded;
 }
 const o=record(v,['kind','requestId','holdId','eventId','corpId','origin','sourceSnapshotHash','authorHash','attachmentIndex','attachmentKind','sourceRef','assetId','assetHash','credentialGeneration']);
 if(o.kind!=='ready'||!str(o.requestId,uuid)||o.holdId!==holdId||!positive(o.eventId)||!str(o.corpId,corp)||!['inline','inherited'].includes(o.origin as string)||!str(o.sourceSnapshotHash,hash)||!str(o.authorHash,hash)||(o.origin==='inline'&&o.sourceSnapshotHash!==o.authorHash)||o.attachmentIndex!==index||!['image','video','file','miniprogram'].includes(o.attachmentKind as string)||!small(o.sourceRef,4096)||!small(o.assetId,512)||!str(o.assetHash,hash)||!small(o.credentialGeneration,128))return fail();
 return Object.freeze(o) as unknown as Source;
}
function marker(v:unknown,source:Source):Marked {
 const o=record(v,['kind','requestId','markId']);if(o.kind!=='marked'||o.requestId!==source.requestId||!str(o.markId,uuid))return fail();return Object.freeze(o) as unknown as Marked;
}
function receipt(v:unknown,source:Source):Recorded {
 const o=record(v,['kind','holdId','attachmentIndex','requestId']);if(o.kind!=='recorded'||o.holdId!==source.holdId||o.attachmentIndex!==source.attachmentIndex||o.requestId!==source.requestId)return fail();return Object.freeze(o) as unknown as Recorded;
}
async function digest(bytes:ArrayBuffer):Promise<string>{const h=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,'0')).join('');}
/** `holdId,index` are opaque server-selected work identity; never accepts mediaId,
 * URLs to fetch, provider credentials or bytes from the requester. UNKNOWN or
 * any lost COMMIT ACK is propagated, never retried. Returns HOLD only. */
export function createWelcomeMediaWorker(deps:MediaServerDependencies){
 return Object.freeze({async run(holdId:string,index:number):Promise<Readonly<{kind:'hold'|'recorded';authorization:'HOLD'}>>{
  if(!str(holdId,uuid)||!indexValue(index))return fail();
  const source=prepared(await deps.transactions.prepare(holdId,index),holdId,index);
  if(source.kind!=='ready')return Object.freeze({kind:source.kind,authorization:'HOLD'});
  const asset=await deps.readApprovedAsset(source);
  const type:EnterpriseWechatTemporaryMediaType=source.attachmentKind==='miniprogram'?'image':source.attachmentKind;
  const normalized=normalizeEnterpriseWechatTemporaryMedia({type,filename:asset.filename,contentType:asset.contentType,bytes:asset.bytes});
  const assetHash=await digest(normalized.bytes);if(assetHash!==source.assetHash)return fail();
  const provider=await deps.providerFor(source.corpId,source.credentialGeneration);
  const mark=marker(await deps.transactions.mark(source,assetHash),source);
  let providerResult:Awaited<ReturnType<EnterpriseWechatProviderClient['uploadTemporaryMedia']>>;
  try {providerResult=await provider.uploadTemporaryMedia({type,filename:normalized.filename,contentType:normalized.contentType,bytes:new Uint8Array(normalized.bytes)});}
  catch {await deps.transactions.finish(source,mark,Object.freeze({kind:'UNKNOWN'}));return Object.freeze({kind:'hold',authorization:'HOLD'});}
  // Validate the normalized ACK before persistence. SQL must recheck against DB
  // clock and authoritative type; this local check is not provider proof.
  let r:Record<string,unknown>;
  try {r=record(providerResult,['type','mediaId','createdAt']);}
  catch {await deps.transactions.finish(source,mark,Object.freeze({kind:'UNKNOWN'}));return Object.freeze({kind:'hold',authorization:'HOLD'});}
  if(r.type!==type||!str(r.mediaId,id)||!positive(r.createdAt)){await deps.transactions.finish(source,mark,Object.freeze({kind:'UNKNOWN'}));return Object.freeze({kind:'hold',authorization:'HOLD'});}
  // No JS clock is used as a database proof. Zero/overflow are ruled out, and
  // actual expiration/cache eligibility is determined by the fixed SQL port.
  try {enterpriseWechatTemporaryMediaExpiresAt(r.createdAt,r.createdAt);} catch {await deps.transactions.finish(source,mark,Object.freeze({kind:'UNKNOWN'}));return Object.freeze({kind:'hold',authorization:'HOLD'});}
  const finished=await deps.transactions.finish(source,mark,Object.freeze({kind:'ACK',type,mediaId:r.mediaId,createdAt:r.createdAt}));
  receipt(finished,source);return Object.freeze({kind:'recorded',authorization:'HOLD'});
 }});
}
