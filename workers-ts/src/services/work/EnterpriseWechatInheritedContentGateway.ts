import {sql} from 'drizzle-orm';
import {withTx,type Container} from '@/lib/di';
import {acquireAdminAuthorityWriteBarrier,assertAdminAuthoritySession,loadAdminAuthorityLiveActor,type AdminAuthorityActor} from '@/services/admin/AdminAuthorityWriteService';
import {acquireAdminAuthorityMenuLock} from '@/migrations/adminAuthorityOperation';
import {requiredAdminPermission} from '@/services/admin/AdminPermissionService';

/** Context must originate from actual admin middleware; injected scope/bucket and
 * transaction are server capabilities, not HTTP content or authorization proof. */
export interface AuthenticatedAdminContext {get(key:'adminId'|'socketAuthVersion'|'socketTokenExp'):unknown}
export interface ServerCorpScope {readonly corpId:string}
type Item=Readonly<{index:number;kind:'image'|'video'|'file'|'miniprogram';sourceRef:string;attachmentId:number;objectKey:string;size:number;contentType:string}>;
type Receipt=Readonly<{version:1;kind:'captured'|'unavailable';welcomeId:number;revision:number;itemCount?:number;reason?:'unsupported_source';authorization:'HOLD'}>;
const key=/^attachments\/admin\/1\/[0-9]{4}\/[0-9]{2}\/[0-9a-f-]{36}\.(?:jpg|png|webp|gif|mp4)$/u;
const mime=/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u;
const hash=/^[0-9a-f]{64}$/u;
const invalid=():never=>{throw Error('inherited_content_invalid');};
function int(x:unknown,min:number,max:number):x is number{return typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;}
function object(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v))||Reflect.ownKeys(v).length!==keys.length)return invalid();const o:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return invalid();o[k]=d.value;}return o;}
function result(rows:unknown):unknown{if(!Array.isArray(rows)||rows.length!==1)return invalid();const d=Object.getOwnPropertyDescriptor(rows,'0');if(!d||!('value'in d)||!d.value||typeof d.value!=='object')return invalid();const e=Object.getOwnPropertyDescriptor(d.value,'evidence');if(!e||!e.enumerable||!('value'in e))return invalid();return e.value;}
async function readHash(bucket:Pick<R2Bucket,'get'>,item:Item):Promise<string>{
 const value=await bucket.get(item.objectKey);if(!value||value.key!==item.objectKey||value.size!==item.size||typeof value.version!=='string'||value.version.length<1||value.version.length>512||typeof value.etag!=='string'||value.etag.length<1||value.etag.length>512||value.customMetadata?.ownerType!=='1'||value.customMetadata?.ownerId!=='0'||value.httpMetadata?.contentType!==item.contentType)return invalid();
 const reader=value.body.getReader(),chunks:Uint8Array[]=[];let count=0,chunkCount=0;try{for(;;){const part=await reader.read();if(part.done)break;if(++chunkCount>4096||!(part.value instanceof Uint8Array))return invalid();count+=part.value.byteLength;if(count>item.size||count>20971520)return invalid();chunks.push(new Uint8Array(part.value));}}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 if(count!==item.size)return invalid();const bytes=new Uint8Array(count);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}const h=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,'0')).join('');
}
/** Explicitly authorize content use at an already 0190-owned revision. No
 * welcome/owner writes, no caller-supplied URLs, bytes, actor, or approval. */
export async function authorizeOwnedInheritedContent(c:AuthenticatedAdminContext,container:Container,scope:ServerCorpScope,reference:unknown,bucket:Pick<R2Bucket,'get'>,assetOrigin:string):Promise<Receipt>{
 const input=object(reference,['welcomeId','revision']);if(!int(input.welcomeId,1,2147483647)||!int(input.revision,1,2147483647))return invalid();const welcomeId=input.welcomeId,revision=input.revision;
 const corpId=scope.corpId;if(typeof corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(corpId)||!bucket||typeof bucket.get!=='function'||typeof assetOrigin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/u.test(assetOrigin))return invalid();let url:URL;try{url=new URL(assetOrigin);}catch{return invalid();}if(url.origin!==assetOrigin||url.pathname!=='/'||url.search||url.hash||url.username||url.password)return invalid();
 const actor:AdminAuthorityActor=Object.freeze({id:c.get('adminId') as number,authVersion:c.get('socketAuthVersion') as string,expiresAt:c.get('socketTokenExp') as number});assertAdminAuthoritySession(actor);
 const capability=requiredAdminPermission('GET','/adminapi/file/file');if(capability!=='attachment.view')return invalid();
 return withTx(container,async tx=>{
  await acquireAdminAuthorityWriteBarrier(tx);await acquireAdminAuthorityMenuLock(tx);
  for(const cap of ['enterprise_wechat.manage',capability]){const a=await loadAdminAuthorityLiveActor(tx,actor,cap);if(a.id!==actor.id)return invalid();}
  const raw=result(await tx.execute(sql`SELECT public.wcb_welcome_content_pending_v219(${welcomeId}::integer,${revision}::integer,${corpId}::text,${actor.id}::integer) AS evidence`));if(!raw||typeof raw!=='object')return invalid();const k=Object.getOwnPropertyDescriptor(raw,'kind');if(!k||!k.enumerable||!('value'in k))return invalid();
  let output:Receipt;
  if(k.value==='unavailable'){const p=object(raw,['version','kind','welcomeId','revision','reason','authorization']);if(p.version!==1||p.welcomeId!==welcomeId||p.revision!==revision||p.reason!=='unsupported_source'||p.authorization!=='HOLD')return invalid();output=Object.freeze(p) as unknown as Receipt;}
  else {const p=object(raw,['version','kind','welcomeId','revision','corpId','actorId','ownerDigest','items','authorization']);if(p.version!==1||p.kind!=='pending'||p.welcomeId!==welcomeId||p.revision!==revision||p.corpId!==corpId||p.actorId!==actor.id||typeof p.ownerDigest!=='string'||!hash.test(p.ownerDigest)||p.authorization!=='HOLD'||!Array.isArray(p.items)||Object.getPrototypeOf(p.items)!==Array.prototype||p.items.length>9||Reflect.ownKeys(p.items).length!==p.items.length+1)return invalid();
   const items:Item[]=[];for(let i=0;i<p.items.length;i++){const d=Object.getOwnPropertyDescriptor(p.items,String(i));if(!d||!d.enumerable||!('value'in d))return invalid();const v=object(d.value,['index','kind','sourceRef','attachmentId','objectKey','size','contentType']);if(!int(v.index,0,8)||(items.length>0&&items[items.length-1]!.index>=v.index)||!['image','video','file','miniprogram'].includes(v.kind as string)||!int(v.attachmentId,1,2147483647)||typeof v.sourceRef!=='string'||![`/api/assets/${v.attachmentId}`,`${assetOrigin}/api/assets/${v.attachmentId}`].includes(v.sourceRef)||typeof v.objectKey!=='string'||!key.test(v.objectKey)||!int(v.size,1,20971520)||typeof v.contentType!=='string'||v.contentType.length>127||!mime.test(v.contentType))return invalid();items.push(Object.freeze(v) as unknown as Item);}
   const hashes:{index:number;assetHash:string}[]=[];for(const item of items)hashes.push({index:item.index,assetHash:await readHash(bucket,item)});
   const bundle=JSON.stringify({version:1,welcomeId,revision,items:hashes});const receipt=object(result(await tx.execute(sql`SELECT public.wcb_welcome_content_capture_v219(${welcomeId}::integer,${revision}::integer,${bundle}::text) AS evidence`)),['version','kind','welcomeId','revision','itemCount','authorization']);if(receipt.version!==1||receipt.kind!=='captured'||receipt.welcomeId!==welcomeId||receipt.revision!==revision||receipt.itemCount!==items.length||receipt.authorization!=='HOLD')return invalid();output=Object.freeze(receipt) as unknown as Receipt;
  }
  for(const cap of ['enterprise_wechat.manage',capability]){const a=await loadAdminAuthorityLiveActor(tx,actor,cap);if(a.id!==actor.id)return invalid();}assertAdminAuthoritySession(actor);return output;
 });
}
