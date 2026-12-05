import { withTx, type Container, type DbClient } from '@/lib/di';
import { acquireAdminAuthorityWriteBarrier, assertAdminAuthoritySession, loadAdminAuthorityLiveActor, type AdminAuthorityActor } from '@/services/admin/AdminAuthorityWriteService';
import { acquireAdminAuthorityMenuLock } from '@/migrations/adminAuthorityOperation';
import { captureCommand, type Captured } from './EnterpriseWechatChannelCommandContract';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { withAuthenticatedAssetGrants } from './EnterpriseWechatAssetGrantPort';
import { withContentAssetGrants } from './EnterpriseWechatAssetContentGrantPort';

/** Must be the Hono context after adminRuntimeAuthMiddleware. These values are
 * not accepted as HTTP body/query fields. This structural interface cannot
 * prove middleware was installed or that the context is authentic. */
export interface AuthenticatedAdminContext {
  get(key:'adminId'|'socketAuthVersion'|'socketTokenExp'): unknown;
}
/** This is a server-resolved candidate, not ownership evidence. The fixed SQL
 * accept capability must revalidate corp/channel/credentials in its transaction. */
export interface ServerChannelScope { readonly corpId:string }
/** Server-injected, fixed bounded port; it must execute inside this transaction,
 * independently enforce all channel authorization, fences, complete history,
 * binding/versions and return only durable evidence. A replay must only read
 * its original receipt, never redispatch or create a second operation.
 * Only the fixed R2 binding may be read; no provider upload or send occurs. */
export interface ChannelAcceptPort {
  accept(tx:DbClient, request:Readonly<{actorId:number; captured:Captured}>):Promise<unknown>;
}

export interface ChannelAcceptReceipt {
  readonly version:1; readonly disposition:'accepted'|'replay'; readonly operationId:string;
  readonly channelId:number; readonly corpId:string; readonly actorId:number; readonly requestKey:string;
  readonly requestHash:string; readonly commandKind:'CREATE'|'UPDATE'|'DELETE'; readonly authorRevision:number;
  readonly desiredRevision:number; readonly status:'PENDING'|'ENQUEUING'|'ENQUEUED'|'PROCESSING'|'RETRYABLE'|'RECONCILING'|'SUCCEEDED'|'UNKNOWN'|'DEAD'|'CLOSED'|'CANCELLED';
  readonly everUnknown:boolean;
}
const receiptKeys=['version','disposition','operationId','channelId','corpId','actorId','requestKey','requestHash',
  'commandKind','authorRevision','desiredRevision','status','everUnknown'] as const;
const statuses=['PENDING','ENQUEUING','ENQUEUED','PROCESSING','RETRYABLE','RECONCILING','SUCCEEDED','UNKNOWN','DEAD','CLOSED','CANCELLED'] as const;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
function receiptInvalid():never {throw Error('channel_accept_receipt_invalid');}
function positive(value:unknown):value is number {return typeof value==='number' && Number.isSafeInteger(value) && value>0 && value<=2_147_483_647;}
/** Only primitive data properties are read; result is a fresh frozen copy. */
function decodeReceipt(value:unknown, captured:Captured):ChannelAcceptReceipt {
  let row:Record<string,unknown>;
  try {
    if (!value || typeof value!=='object' || Array.isArray(value) || ![Object.prototype,null].includes(Object.getPrototypeOf(value))) return receiptInvalid();
    const keys=Reflect.ownKeys(value);
    if (keys.length!==receiptKeys.length || keys.some(k=>typeof k!=='string' || !receiptKeys.includes(k as typeof receiptKeys[number]))) return receiptInvalid();
    row=Object.create(null) as Record<string,unknown>;
    for (const key of receiptKeys) {
      const d=Object.getOwnPropertyDescriptor(value,key);
      if (!d || !d.enumerable || !('value' in d)) return receiptInvalid();
      row[key]=d.value as unknown;
    }
  } catch {return receiptInvalid();}
  if (row.version!==1 || !['accepted','replay'].includes(row.disposition as string)
    || typeof row.operationId!=='string' || !uuid.test(row.operationId)
    || !positive(row.channelId) || !positive(row.actorId) || !positive(row.authorRevision) || !positive(row.desiredRevision)
    || row.desiredRevision<row.authorRevision || row.corpId!==captured.context.corpId || row.actorId!==captured.context.actorId
    || row.requestKey!==captured.command.requestKey || row.requestHash!==captured.requestHash
    || row.commandKind!==captured.command.kind || typeof row.status!=='string' || !statuses.includes(row.status as typeof statuses[number])
    || typeof row.everUnknown!=='boolean' || (row.status==='UNKNOWN'||row.status==='RECONCILING') && !row.everUnknown
    || row.everUnknown===true && !['UNKNOWN','RECONCILING','SUCCEEDED','CLOSED','DEAD'].includes(row.status)
    || captured.command.kind!=='CREATE' && row.channelId!==captured.command.channelId) return receiptInvalid();
  if (captured.command.kind==='CREATE' && (row.authorRevision!==1 || row.desiredRevision!==1)
    || captured.command.kind==='UPDATE' && row.authorRevision!==captured.command.expectedRevision!+1
    || captured.command.kind==='DELETE' && row.authorRevision!==captured.command.expectedRevision) return receiptInvalid();
  if (row.disposition==='accepted' && (row.status!=='PENDING' || row.everUnknown!==false)) return receiptInvalid();
  return Object.freeze(row) as unknown as ChannelAcceptReceipt;
}

/** `preparedCommand` must be built by a trusted route/legacy form adapter using
 * independently supplied route id, request key and revision. It must never be
 * the raw HTTP body. Port implementation and connection are server-injected.
 * No result is itself proof of an installed SQL capability or PG role profile. */
export async function acceptAdminChannelWithContentGrantFromContext(c:AuthenticatedAdminContext, container:Container,
  serverScope:ServerChannelScope, preparedCommand:unknown, port:ChannelAcceptPort,
  bucket:Pick<R2Bucket,'get'>, assetOrigin:string):Promise<ChannelAcceptReceipt> {
  const actor:AdminAuthorityActor=Object.freeze({id:c.get('adminId') as number,
    authVersion:c.get('socketAuthVersion') as string,expiresAt:c.get('socketTokenExp') as number});
  assertAdminAuthoritySession(actor);
  const corpId=serverScope.corpId;
  const assetCapability=requiredAdminPermission('GET','/adminapi/file/file');
  if (assetCapability!=='attachment.view') throw Error('channel_asset_permission_unresolved');
  const guarded=withContentAssetGrants(withAuthenticatedAssetGrants(port),bucket,assetOrigin);
  const accept=guarded.accept;
  if (typeof accept!=='function') throw Error('channel_accept_port_unavailable');
  // captureCommand synchronously snapshots the source before its first await.
  const captured=await captureCommand({corpId,actorId:actor.id},preparedCommand);
  const request=Object.freeze({actorId:actor.id,captured});
  return withTx(container,async tx => {
    await acquireAdminAuthorityWriteBarrier(tx);
    await acquireAdminAuthorityMenuLock(tx);
    const before=await loadAdminAuthorityLiveActor(tx,actor,'enterprise_wechat.manage');
    if (before.id!==actor.id) throw Error('channel_admin_identity_changed');
    const assetBefore=await loadAdminAuthorityLiveActor(tx,actor,assetCapability);
    if (assetBefore.id!==actor.id) throw Error('channel_admin_identity_changed');
    const receipt=decodeReceipt(await accept.call(guarded,tx,request),captured);
    const after=await loadAdminAuthorityLiveActor(tx,actor,'enterprise_wechat.manage');
    if (after.id!==actor.id) throw Error('channel_admin_identity_changed');
    const assetAfter=await loadAdminAuthorityLiveActor(tx,actor,assetCapability);
    if (assetAfter.id!==actor.id) throw Error('channel_admin_identity_changed');
    assertAdminAuthoritySession(actor);
    return receipt;
  });
}
