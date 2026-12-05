import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import type {Captured} from './EnterpriseWechatChannelCommandContract';
/** Structurally identical to the actual authenticated gateway ChannelAcceptPort.
 * Install ONLY as its fixed port inside acceptAdminChannelFromContext: the
 * context/session, live permission before+after, and physical transaction are
 * provided by that gateway, not by this structural TypeScript interface. */
export interface GatewayAcceptPort {accept(tx:DbClient,request:Readonly<{actorId:number;captured:Captured}>):Promise<unknown>}
const uid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
function fail():never{throw Error('asset_grant_port_invalid');}
function data(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v))||Reflect.ownKeys(v).length!==keys.length)return fail();const r:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return fail();r[k]=d.value;}return r;}
export function withAuthenticatedAssetGrants(delegate:GatewayAcceptPort):GatewayAcceptPort{
 if(!delegate||typeof delegate.accept!=='function')return fail();
 return Object.freeze({async accept(tx:DbClient,request:Readonly<{actorId:number;captured:Captured}>):Promise<unknown>{
  if(!tx||typeof tx.execute!=='function'||!request||!request.captured||request.actorId!==request.captured.context.actorId)return fail();
  const expected={actorId:request.actorId,corpId:request.captured.context.corpId,requestKey:request.captured.command.requestKey,requestHash:request.captured.requestHash,kind:request.captured.command.kind};
  const receipt=await delegate.accept(tx,request);
  const r=data(receipt,['version','disposition','operationId','channelId','corpId','actorId','requestKey','requestHash','commandKind','authorRevision','desiredRevision','status','everUnknown']);
  if(r.version!==1||!['accepted','replay'].includes(r.disposition as string)||typeof r.operationId!=='string'||!uid.test(r.operationId)||r.actorId!==expected.actorId||r.corpId!==expected.corpId||r.requestKey!==expected.requestKey||r.requestHash!==expected.requestHash||r.commandKind!==expected.kind)return fail();
  if(r.disposition==='accepted'&&expected.kind!=='DELETE'){
   if(r.status!=='PENDING'||r.everUnknown!==false)return fail();
   const rows=await tx.execute<{evidence:unknown}>(sql`SELECT public.wcb_channel_asset_grant_capture_candidate_v1(${r.operationId}::uuid) AS evidence`);
   if(!Array.isArray(rows)||rows.length!==1)return fail();const d=Object.getOwnPropertyDescriptor(rows,'0');if(!d||!('value'in d)||!d.value||typeof d.value!=='object')return fail();const e=Object.getOwnPropertyDescriptor(d.value,'evidence');if(!e||!e.enumerable||!('value'in e))return fail();
   const result=data(e.value,['version','kind','operationId','created','unavailable','authorization']);
   if(result.version!==1||result.kind!=='captured'||result.operationId!==r.operationId||result.authorization!=='HOLD'||!Number.isSafeInteger(result.created)||!Number.isSafeInteger(result.unavailable)||(result.created as number)<0||(result.unavailable as number)<0||(result.created as number)+(result.unavailable as number)>9)return fail();
  }
  // Real outer gateway independently decodes every receipt field and performs
  // final live permission/session checks before transaction completion.
  return Object.freeze(r);
 }});
}
