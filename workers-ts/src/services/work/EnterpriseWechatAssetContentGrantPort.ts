import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import type {Captured} from './EnterpriseWechatChannelCommandContract';
import type {GatewayAcceptPort} from './EnterpriseWechatAssetGrantPort';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,sha=/^[0-9a-f]{64}$/u;
const key=/^attachments\/admin\/1\/[0-9]{4}\/[0-9]{2}\/[0-9a-f-]{36}\.(?:jpg|png|webp|gif|mp4)$/u,mime=/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u;
const fail=():never=>{throw Error('asset_content_grant_invalid');};
function obj(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v))||Reflect.ownKeys(v).length!==keys.length)return fail();const o:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return fail();o[k]=d.value;}return o;}
function integer(v:unknown,min:number,max:number):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;}
function result(rows:unknown):unknown{if(!Array.isArray(rows)||rows.length!==1)return fail();const d=Object.getOwnPropertyDescriptor(rows,'0');if(!d||!('value'in d)||!d.value||typeof d.value!=='object')return fail();const e=Object.getOwnPropertyDescriptor(d.value,'evidence');if(!e||!e.enumerable||!('value'in e))return fail();return e.value;}
type PendingItem=Readonly<{index:number;kind:'image'|'video'|'file'|'miniprogram';sourceRef:string;attachmentId:number;objectKey:string;size:number;contentType:string}>;
/** 217's bounded R2 reader logic adapted for the SQL-derived pending item;
 * its caller is private, so no external caller can choose a bucket key. */
async function readHash(bucket:Pick<R2Bucket,'get'>,item:PendingItem):Promise<string>{
 const value=await bucket.get(item.objectKey);if(!value||value.key!==item.objectKey||value.size!==item.size||typeof value.version!=='string'||value.version.length<1||value.version.length>512||typeof value.etag!=='string'||value.etag.length<1||value.etag.length>512||value.customMetadata?.ownerType!=='1'||value.customMetadata?.ownerId!=='0'||value.httpMetadata?.contentType!==item.contentType)return fail();
 const reader=value.body.getReader(),chunks:Uint8Array[]=[];let count=0,chunkCount=0;try{for(;;){const part=await reader.read();if(part.done)break;if(++chunkCount>4096||!(part.value instanceof Uint8Array))return fail();count+=part.value.byteLength;if(count>item.size||count>20971520)return fail();chunks.push(new Uint8Array(part.value));}}catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 if(count!==item.size)return fail();const bytes=new Uint8Array(count);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 const hash=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
/** The actual derived gateway first applies 217 grant wrapper, then this wrapper
 * in the same tx, and checks both live permissions after returning. A trusted
 * bucket/tx and an actual authenticated gateway are installation prerequisites. */
export function withContentAssetGrants(delegate:GatewayAcceptPort,bucket:Pick<R2Bucket,'get'>,assetOrigin:string):GatewayAcceptPort{
 if(!delegate||typeof delegate.accept!=='function'||!bucket||typeof bucket.get!=='function'||typeof assetOrigin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/u.test(assetOrigin))return fail();let u:URL;try{u=new URL(assetOrigin);}catch{return fail();}if(u.origin!==assetOrigin||u.pathname!=='/'||u.search||u.hash||u.username||u.password)return fail();
 const accept=delegate.accept;
 return Object.freeze({async accept(tx:DbClient,request:Readonly<{actorId:number;captured:Captured}>):Promise<unknown>{
  if(!tx||typeof tx.execute!=='function'||!request||!request.captured||request.actorId!==request.captured.context.actorId)return fail();
  const expected=Object.freeze({actorId:request.actorId,corpId:request.captured.context.corpId,requestKey:request.captured.command.requestKey,requestHash:request.captured.requestHash,kind:request.captured.command.kind});
  const receipt=await accept.call(delegate,tx,request);const r=obj(receipt,['version','disposition','operationId','channelId','corpId','actorId','requestKey','requestHash','commandKind','authorRevision','desiredRevision','status','everUnknown']);
  if(r.version!==1||!['accepted','replay'].includes(r.disposition as string)||typeof r.operationId!=='string'||!uuid.test(r.operationId)||r.actorId!==expected.actorId||r.corpId!==expected.corpId||r.requestKey!==expected.requestKey||r.requestHash!==expected.requestHash||r.commandKind!==expected.kind)return fail();
  if(r.disposition!=='accepted'||expected.kind==='DELETE')return Object.freeze(r);
  if(r.status!=='PENDING'||r.everUnknown!==false||!integer(r.channelId,1,2147483647)||!integer(r.authorRevision,1,2147483647))return fail();
  const v=result(await tx.execute(sql`SELECT public.wcb_channel_content_pending_candidate_v1(${r.operationId}::uuid) AS evidence`));if(!v||typeof v!=='object')return fail();const d=Object.getOwnPropertyDescriptor(v,'kind');if(!d||!d.enumerable||!('value'in d))return fail();
  if(d.value==='unavailable'){const q=obj(v,['version','kind','operationId','reason','authorization']);if(q.version!==1||q.operationId!==r.operationId||q.reason!=='unsupported_source'||q.authorization!=='HOLD')return fail();return Object.freeze(r);}
  const p=obj(v,['version','kind','operationId','corpId','channelId','actorId','authorRevision','authorHash','items','authorization']);
  if(p.version!==1||p.kind!=='pending'||p.operationId!==r.operationId||p.corpId!==r.corpId||p.channelId!==r.channelId||p.actorId!==r.actorId||p.authorRevision!==r.authorRevision||typeof p.authorHash!=='string'||!sha.test(p.authorHash)||p.authorization!=='HOLD'||!Array.isArray(p.items)||Object.getPrototypeOf(p.items)!==Array.prototype||p.items.length>9||Reflect.ownKeys(p.items).length!==p.items.length+1)return fail();
  const items:PendingItem[]=[];for(let i=0;i<p.items.length;i++){const d=Object.getOwnPropertyDescriptor(p.items,String(i));if(!d||!d.enumerable||!('value'in d))return fail();const q=obj(d.value,['index','kind','sourceRef','attachmentId','objectKey','size','contentType']);
   if(!integer(q.index,0,8)||(items.length>0&&items[items.length-1]!.index>=q.index)||!['image','video','file','miniprogram'].includes(q.kind as string)||!integer(q.attachmentId,1,2147483647)||typeof q.sourceRef!=='string'||![`/api/assets/${q.attachmentId}`,`${assetOrigin}/api/assets/${q.attachmentId}`].includes(q.sourceRef)||typeof q.objectKey!=='string'||!key.test(q.objectKey)||!integer(q.size,1,20971520)||typeof q.contentType!=='string'||q.contentType.length>127||!mime.test(q.contentType))return fail();items.push(Object.freeze(q) as unknown as PendingItem);}
  // Only fixed SQL-derived immutable descriptors reach the private R2 reader;
  // object contents are never returned to caller, cached here or accepted as input.
  const hashes:{index:number;assetHash:string}[]=[];for(const item of items)hashes.push({index:item.index,assetHash:await readHash(bucket,item)});
  const bundle=JSON.stringify({version:1,operationId:r.operationId,items:hashes});
  const captured=result(await tx.execute(sql`SELECT public.wcb_channel_content_capture_candidate_v1(${r.operationId}::uuid,${bundle}::text) AS evidence`));const c=obj(captured,['version','kind','operationId','itemCount','authorization']);
  if(c.version!==1||c.kind!=='captured'||c.operationId!==r.operationId||c.itemCount!==items.length||c.authorization!=='HOLD')return fail();
  return Object.freeze(r);
 }});
}
