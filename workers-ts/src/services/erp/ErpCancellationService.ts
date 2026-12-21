import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, withTx, type Container, type DbClient } from '@/lib/di';
import { erpOperation } from '@/models/erp';
import { orderWaybillJob, storeOrderOutbox, storeOrderStatus as history } from '@/models/schema';
import { excludeDelegatedOrders, verifySelfOperatedOrderContents } from '@/services/admin/AdminSelfOperatedOrderScope';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { orderDeliveryNoticeEventKey } from '@/services/order/OrderNotificationOutboxService';
import { BadRequestException, ValidateException } from '@/utils/errors';
import { erpConflict, erpDeadlines } from './ErpConnectionPolicy';
import type { ErpCancelInput } from './ErpInput';
import { pendingErpOrderReview, resolveErpOrderEvent } from './ErpOrderMapping';
import { ErpOperationService, erpOperationDto, type ErpRuntimeSnapshot } from './ErpOperationService';
import { parcelRows, pendingErpParcel } from './ErpPendingParcel';
import type { ErpObservedOrder } from './ErpProviderFacts';
import { erpCanonical, erpSha256 } from './ErpProtocol';

const conflict = () => erpConflict('ERP 取消记录与本地待发货订单不一致');
const pending = 'pending_cancellation_review';
const changeType = 'erp_cancel_review';

async function verifyUnshipped(tx:DbClient, env:Env, provider:ErpObservedOrder, id:number,
  plan:{source:string;lines:string}) {
  await excludeDelegatedOrders(tx,[id],env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME!==undefined ||
    env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME!==undefined,conflict);
  const {row,lines}=await parcelRows(tx,provider,id,'cancel');
  if (JSON.stringify(row)!==plan.source || JSON.stringify(lines)!==plan.lines ||
    row.deliveryType || row.deliveryUid || row.deliveryId || row.deliveryName || row.deliveryCode ||
    row.fictitiousContent || row.kuaidiLabel || row.expressDump || row.staffId || row.clerkId ||
    row.divisionId || row.divisionStaffId || row.divisionAgentId || row.payTime<=0 ||
    lines.some(line=>line.refundNum || line.staffId || line.deliveryId || !line.skuUnique)) throw conflict();
  await verifySelfOperatedOrderContents(tx,{id,uid:row.uid,total:row.totalNum},conflict);
  const [waybill]=await tx.select({id:orderWaybillJob.id}).from(orderWaybillJob).where(or(
    eq(orderWaybillJob.orderId,id),eq(orderWaybillJob.rootOrderId,id))).limit(1);
  const [notice]=await tx.select({id:storeOrderOutbox.id}).from(storeOrderOutbox)
    .where(eq(storeOrderOutbox.eventKey,orderDeliveryNoticeEventKey(id))).limit(1);
  if (waybill || notice) throw conflict();
}

// A signed cancel push names only the external order. A freshly queried
// provider status is evidence for the reviewer, never authority to reverse a
// payment, restore inventory or change the local order's fulfillment state.
export async function reviewErpCancellation(container:Container,env:Env,snapshot:ErpRuntimeSnapshot,
  input:ErpCancelInput,orders:ErpObservedOrder[],observedAt:number,sourceTs:number,baseKey:string) {
  const provider=orders[0];
  if (orders.length!==1 || provider.status!=='Cancelled' || provider.shopId!==snapshot.config.defaultShopId ||
    provider.items.some(line=>line.status!=='Cancelled' || !line.externalRowId)) return;
  if (provider.orderId!==input.orderId || provider.logisticsId || provider.logisticsCompany || provider.logisticsCode)
    throw conflict();
  const observation={callback:input,provider:{orders}};
  const fresh=()=>{
    const age=Math.floor(Date.now()/1000)-observedAt;
    if (!Number.isSafeInteger(age) || age<0 || age>30) throw conflict();
  };
  return withTx(container,async tx=>{
    await erpDeadlines(tx);
    const operations=new ErpOperationService(createContainerFromDb(tx),env);
    await operations.recheck(tx,snapshot);
    const plan=await pendingErpParcel(tx,snapshot,provider,'cancel');
    if (!plan) {
      fresh();
      const pendingRecord=await pendingErpOrderReview(tx,operations,snapshot,input,sourceTs,baseKey,observation);
      fresh();
      return pendingRecord;
    }
    const {scope}=plan,id=scope.activeOrderId;
    if (!id) throw conflict();
    await lockOrderSettlement(tx,id);
    await verifyUnshipped(tx,env,provider,id,plan);
    fresh();
    const mapping=await resolveErpOrderEvent(tx,snapshot,input,baseKey,observation,scope);
    const {key:businessKey,facts}=mapping;
    const receipts=()=>tx.select().from(erpOperation).where(and(eq(erpOperation.kind,'cancel'),
      or(sql`scope->>'activeOrderId'=${String(id)}`,and(eq(erpOperation.connectionId,snapshot.connection.id),
        eq(erpOperation.businessKey,businessKey))))).limit(2).for('update',{noWait:true});
    const logs=()=>tx.select().from(history).where(and(eq(history.oid,id),
      inArray(history.changeType,[changeType,'delivery_goods','erp_delivery']))).limit(2).for('update',{noWait:true});
    const description=(key:string)=>`ERP 返回取消状态，本地订单待审核（${key}）`;
    const prior=await receipts(),events=await logs();
    const previous=prior[0];
    if (previous) {
      if (prior.length!==1 || previous.connectionId!==snapshot.connection.id || previous.businessKey!==businessKey ||
        previous.connectionRevision!==snapshot.connection.revision || previous.capabilityVersion!==snapshot.connection.capabilityVersion ||
        previous.scopeRevision!==snapshot.connection.scopeRevision || previous.credentialVersion!==snapshot.credential.version ||
        previous.state!=='observed' || previous.errorCode!==pending || previous.leaseHash!==null ||
        previous.leaseExpiresAt!==null || previous.businessResult!==null || previous.completedAt!==null ||
        previous.paymentAdmissionId!==null || previous.requestHash!==erpSha256(erpCanonical(input)) ||
        previous.observationHash!==erpSha256(erpCanonical(facts)) || erpCanonical(previous.providerFacts)!==erpCanonical(facts) ||
        erpCanonical(previous.scope)!==erpCanonical(scope) || events.length!==1 || events[0].changeType!==changeType ||
        events[0].changeMessage!==description(previous.id) || events[0].changeTime!==previous.updatedAt) throw conflict();
      fresh();
      await mapping.verify?.();
      return {completed:false,receipt:erpOperationDto(previous)};
    }
    if (events.length) throw conflict();
    const admission=await operations.claim(snapshot,input.kind,businessKey,input,sourceTs,scope,facts);
    if (admission.replay) throw conflict();
    const record=await operations.pending(admission,pending);
    if (erpCanonical(record)!==erpCanonical({...admission.operation,errorCode:pending,leaseHash:null,
      leaseExpiresAt:null,updatedAt:record.updatedAt})) throw conflict();
    const event={oid:id,changeType,changeMessage:description(record.id),changeTime:record.updatedAt};
    const [written]=await tx.insert(history).values(event).returning();
    await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
    const saved=await logs(),final=await receipts();
    if (!written || written.id<1 || saved.length!==1 || erpCanonical(saved[0])!==erpCanonical({id:written.id,...event}) ||
      final.length!==1 || erpCanonical(final[0])!==erpCanonical(record)) throw conflict();
    await verifyUnshipped(tx,env,provider,id,plan);
    await operations.recheck(tx,snapshot);
    fresh();
    await mapping.verify?.();
    return {completed:false,receipt:erpOperationDto(record)};
  }).catch(error=>{
    if (error instanceof BadRequestException || error instanceof ValidateException) throw conflict();
    throw error;
  });
}
