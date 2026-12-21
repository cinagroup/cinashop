import { createHmac } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { storeOrderCartInfo as cart, type OrderWaybillJob as Job } from '@/models/schema';
import { lockDispatchParcel, verifyPendingParcel } from '@/services/admin/AdminLegacyDispatchScope';
import { dispatchInput } from '@/services/admin/AdminLegacyDispatchInput';
import { ApiException } from '@/utils/errors';
import { WaybillConfigurationError } from './CrmebOnePassWaybillProvider';

export const queueEvent = 'order.waybill:queue8:';
const invalid=()=>new WaybillConfigurationError('平台批次与已核对的签发资料不符');

export function queueJobIdentity(row:Job) {
  return [row.id,row.orderId,row.orderNo,row.actorId,row.requestHash,row.requestKey,row.eventKey,row.addTime,
    row.carrierId,row.carrierCode,row.carrierName,row.carrierConfig,row.templateId,row.cloudPrinterId,
    row.senderName,row.senderPhone,row.senderAddress,row.cartSelection];
}

export async function queueJobSeal(tx:DbClient,env:Env,j:Job) {
  if (!env.APP_KEY || j.eventKey!==queueEvent+j.requestKey || j.actorType!=='admin' || j.actorServiceId ||
    j.rootOrderId!==j.orderId || j.storeId || j.supplierId || j.fulfillmentMode!=='whole' || j.cartSelection!=='[]') throw invalid();
  const command=dispatchInput({type:1,express_record_type:2,carrier_id:j.carrierId},j.requestKey,false,false);
  const {row,rootId}=await lockDispatchParcel(tx,env,j.orderId,command);
  if (rootId!==j.orderId || row.orderId!==j.orderNo || row.type || row.productType) throw invalid();
  await verifyPendingParcel(tx,row,rootId,command);
  const lines=await tx.select({id:cart.id,version:sql<string>`xmin::text`}).from(cart)
    .where(eq(cart.oid,row.id)).orderBy(cart.id).limit(201);
  return createHmac('sha256',env.APP_KEY).update(JSON.stringify(['queue-waybill-consent-v1',queueJobIdentity(j),row,lines])).digest('hex');
}

export async function verifyQueueJob(tx:DbClient,env:Env,j:Job) {
  const rows=await tx.execute(sql`select b.seal from cinashop_manual_retry.waybill b
    join only public.queue_list q on q.id=b.queue_id
    join only public.queue_auxiliary a on a.id=b.line_id and a.binding_id=q.id
    where b.job_id=${j.id} and b.job_key=${j.requestKey}::uuid and b.actor_id=${j.actorId} and b.terminal is null
      and b.order_id=${j.orderId} and a.relation_id=b.order_id and a.type=4 and a.status=0
      and q.source='admin' and q.is_del=0 and q.type=8 and q.status=1
      and (select count(*) from only public.queue_list h where h.id=q.id)=1 limit 2`);
  try {
    if (rows.length!==1 || rows[0].seal!==await queueJobSeal(tx,env,j)) throw invalid();
  } catch (error) {
    if (error instanceof ApiException && [400,404,409].includes(error.code)) throw invalid();
    throw error;
  }
}
