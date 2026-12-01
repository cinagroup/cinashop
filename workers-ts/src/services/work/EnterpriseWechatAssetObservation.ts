import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const sha=/^[0-9a-f]{64}$/u,corp=/^[A-Za-z0-9_-]{1,18}$/u,key=/^attachments\/admin\/1\/[0-9]{4}\/[0-9]{2}\/[0-9a-f-]{36}\.(?:jpg|png|webp|gif|mp4)$/u;
const mime=/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u;
function fail():never{throw Error('asset_observation_invalid');}
function obj(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v))||Reflect.ownKeys(v).length!==keys.length)return fail();const o:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return fail();o[k]=d.value;}return o;}
function int(v:unknown,min:number,max:number):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;}
type Kind='image'|'video'|'file'|'miniprogram';
export type AssetObservation=Readonly<{version:1;kind:'observed';holdId:string;corpId:string;eventId:number;authorHash:string;origin:'inline'|'inherited';sourceSnapshotHash:string;attachmentIndex:number;attachmentKind:Kind;sourceRef:string;attachmentId:number;objectKey:string;size:number;contentType:string;authorization:'HOLD';requiresTrustedTransactionVerification:true}>;
export type AssetUnavailable=Readonly<{version:1;kind:'unavailable';reason:'source_held'|'inherited_unavailable'|'attachment_missing'|'attachment_invalid'|'unsupported_kind'|'external_or_signed_reference'|'attachment_unavailable';holdId:string;authorization:'HOLD'}>;
export type AssetBytes=Readonly<{kind:'observed';authorization:'HOLD';assetId:string;assetHash:string;objectVersion:string;objectEtag:string;filename:string;contentType:string;bytes:Uint8Array;requiresTrustedTransactionVerification:true}>;
/** Fixed SQL result is not authority. The private brand only prevents accidental
 * substitution inside this process, not fake DB, tenant scope or physical tx. */
export function createWelcomeAssetObserver(assetOrigin:string){
 let u:URL;try{u=new URL(assetOrigin);}catch{return fail();}if(!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/u.test(assetOrigin)||u.origin!==assetOrigin||u.pathname!=='/'||u.search||u.hash||u.username||u.password)return fail();
 const branded=new WeakSet<object>();
 return Object.freeze({
  async observe(tx:Pick<DbClient,'execute'>,holdId:string,index:number):Promise<AssetObservation|AssetUnavailable>{
   if(!tx||typeof tx.execute!=='function'||!uuid.test(holdId)||!int(index,0,8))return fail();
   const rows=await tx.execute<{evidence:unknown}>(sql`SELECT public.wcb_channel_asset_observe_candidate_v1(${holdId}::uuid,${index}::integer) AS evidence`);
   if(!Array.isArray(rows)||rows.length!==1)return fail();const d=Object.getOwnPropertyDescriptor(rows,'0');if(!d||!('value'in d)||!d.value||typeof d.value!=='object')return fail();const e=Object.getOwnPropertyDescriptor(d.value,'evidence');if(!e||!e.enumerable||!('value'in e)||!e.value||typeof e.value!=='object')return fail();const k=Object.getOwnPropertyDescriptor(e.value,'kind');if(!k||!('value'in k))return fail();
   if(k.value==='unavailable'){const o=obj(e.value,['version','kind','reason','holdId','authorization']);if(o.version!==1||o.holdId!==holdId||o.authorization!=='HOLD'||!['source_held','inherited_unavailable','attachment_missing','attachment_invalid','unsupported_kind','external_or_signed_reference','attachment_unavailable'].includes(o.reason as string))return fail();return Object.freeze(o) as unknown as AssetUnavailable;}
   const o=obj(e.value,['version','kind','holdId','corpId','eventId','authorHash','origin','sourceSnapshotHash','attachmentIndex','attachmentKind','sourceRef','attachmentId','objectKey','size','contentType','authorization','requiresTrustedTransactionVerification']);
   if(o.version!==1||o.kind!=='observed'||o.holdId!==holdId||typeof o.corpId!=='string'||!corp.test(o.corpId)||!int(o.eventId,1,2147483647)||typeof o.authorHash!=='string'||!sha.test(o.authorHash)||!['inline','inherited'].includes(o.origin as string)||typeof o.sourceSnapshotHash!=='string'||!sha.test(o.sourceSnapshotHash)||(o.origin==='inline'&&o.sourceSnapshotHash!==o.authorHash)||o.attachmentIndex!==index||!['image','video','file','miniprogram'].includes(o.attachmentKind as string)||!int(o.attachmentId,1,2147483647)||typeof o.sourceRef!=='string'||![`/api/assets/${o.attachmentId}`,`${assetOrigin}/api/assets/${o.attachmentId}`].includes(o.sourceRef)||typeof o.objectKey!=='string'||!key.test(o.objectKey)||!int(o.size,1,20971520)||typeof o.contentType!=='string'||o.contentType.length>127||!mime.test(o.contentType)||o.authorization!=='HOLD'||o.requiresTrustedTransactionVerification!==true)return fail();
   const v=Object.freeze(o) as unknown as AssetObservation;branded.add(v);return v;
  },
  async read(bucket:Pick<R2Bucket,'get'>,observation:AssetObservation):Promise<AssetBytes>{
   if(!bucket||typeof bucket.get!=='function'||!observation||!branded.has(observation))return fail();
   // R2 binding is a deployment-owned capability. No network URL, caller key,
   // external fetch or historical work_media ID is accepted by this API.
   const value=await bucket.get(observation.objectKey);if(!value||value.key!==observation.objectKey||value.size!==observation.size||typeof value.version!=='string'||value.version.length<1||value.version.length>512||typeof value.etag!=='string'||value.etag.length<1||value.etag.length>512||value.customMetadata?.ownerType!=='1'||value.customMetadata?.ownerId!=='0'||value.httpMetadata?.contentType!==observation.contentType)return fail();
   const objectVersion=value.version,objectEtag=value.etag;const reader=value.body.getReader(),chunks:Uint8Array[]=[];let count=0,chunkCount=0;try{for(;;){const part=await reader.read();if(part.done)break;if(++chunkCount>4096||!(part.value instanceof Uint8Array))return fail();count+=part.value.byteLength;if(count>observation.size||count>20971520)return fail();chunks.push(new Uint8Array(part.value));}}catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
   if(count!==observation.size)return fail();const bytes=new Uint8Array(count);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
   const hash=await crypto.subtle.digest('SHA-256',bytes);const assetHash=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
   return Object.freeze({kind:'observed',authorization:'HOLD',assetId:String(observation.attachmentId),assetHash,objectVersion,objectEtag,filename:observation.objectKey.slice(observation.objectKey.lastIndexOf('/')+1),contentType:observation.contentType,bytes,requiresTrustedTransactionVerification:true});
  }
 });
}
