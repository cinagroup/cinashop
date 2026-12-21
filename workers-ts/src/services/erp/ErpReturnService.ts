import { and, eq, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, withTx, type Container, type DbClient } from '@/lib/di';
import { erpOperation, type ErpOperationScope } from '@/models/erp';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderRefund as refund,
  storeOrderStatus as history } from '@/models/schema';
import { excludeDelegatedOrders, verifySelfOperatedOrderContents } from '@/services/admin/AdminSelfOperatedOrderScope';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { assertRefundQuantitiesHeld, readRefundQuantityReservation } from '@/services/order/RefundQuantityReservation';
import { BadRequestException, ValidateException } from '@/utils/errors';
import { erpBinding, erpConflict, erpDeadlines } from './ErpConnectionPolicy';
import { erpObject, erpUniqueJson, type ErpRefundInput } from './ErpInput';
import { pendingErpOrderReview, resolveErpOrderEvent } from './ErpOrderMapping';
import { ErpOperationService, erpOperationDto, type ErpOperationRow, type ErpRuntimeSnapshot } from './ErpOperationService';
import { erpCartIdentity } from './ErpOrderScope';
import type { ErpObservedOrder, ErpObservedReturn } from './ErpProviderFacts';
import { erpCanonical, erpSha256 } from './ErpProtocol';

const conflict = () => erpConflict('ERP 退仓记录与本地售后范围不一致');
const pending = 'pending_refund_review';
const changeType = 'erp_return_received';
function fresh(observedAt: number) {
  const age = Math.floor(Date.now()/1000) - observedAt;
  if (!Number.isSafeInteger(age) || age < 0 || age > 30) throw conflict();
}

// Scope is determined from the physical reservation, never the callback's
// array order, a cart alias or the current product catalogue.
async function resolve(tx: DbClient, env: Env, id: number, input: ErpRefundInput, provider: ErpObservedOrder) {
  const matches = await tx.select().from(order).where(or(eq(order.id,id),eq(order.pid,id),
    eq(order.orderId,input.orderId),eq(order.erpOrderId,input.orderId),eq(order.erpId,input.providerOrderId))).limit(2);
  const row = matches[0];
  if (matches.length!==1 || row.id!==id || row.orderId!==input.orderId || row.erpOrderId!==input.orderId ||
    row.erpId!==input.providerOrderId || row.pid!==0 || row.paid!==1 || row.uid<1 || row.isDel || row.isSystemDel ||
    row.type || row.productType || row.pinkId || row.activityId || row.storeId || row.supplierId || row.merId ||
    row.deliveryUid || row.staffId || row.clerkId || row.divisionId || row.divisionAgentId || row.divisionStaffId ||
    row.supplierAllocationStatus!==2 || row.shippingType!==1 || row.deliveryType!=='express' ||
    !row.deliveryId || row.deliveryId!==provider.logisticsId || row.deliveryCode!==provider.logisticsCode ||
    row.deliveryName!==provider.logisticsCompany || ![1,2,3].includes(row.status) ||
    row.refundStatus!==1 || row.refundType!==4) throw conflict();
  await excludeDelegatedOrders(tx,[id],env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME!==undefined ||
    env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME!==undefined,conflict);
  const [blocked] = await tx.execute(sql`SELECT 1 WHERE EXISTS (
    SELECT 1 FROM public.store_order_fulfillment_branch WHERE
      payment_order_id=${id} OR source_order_id=${id} OR child_order_id=${id})
    OR EXISTS (SELECT 1 FROM public.store_order_cart_info WHERE oid=${id} AND octet_length(cart_info)>65536)
    OR EXISTS (SELECT 1 FROM public.store_order_refund WHERE order_id=${input.refundNo} AND octet_length(cart_info)>65536)`);
  if (blocked) throw conflict();
  const applications = await tx.select().from(refund).where(eq(refund.orderId,input.refundNo)).limit(2);
  const application = applications[0];
  if (!application) return;
  if (applications.length!==1 || application.id<1 || application.storeOrderId!==id || application.uid!==row.uid ||
    application.storeId || application.supplierId || application.isCancel || application.isDel ||
    application.applyType!==2 || application.refundType!==5 || application.refundGoodsType!==1 ||
    !application.refundExpress.trim() || application.refundedTime || Number(application.refundedPrice)!==0) throw conflict();
  // A pre-reservation application cannot authorize a physical line match.
  const claim=readRefundQuantityReservation(application);
  if (!claim) return;
  erpUniqueJson(application.cartInfo??'');
  if (claim.items.length!==input.items.length || !await assertRefundQuantitiesHeld(tx,application)) throw conflict();
  await verifySelfOperatedOrderContents(tx,{id,uid:row.uid,total:row.totalNum},conflict);
  const lines=await tx.select().from(cart).where(eq(cart.oid,id)).orderBy(cart.id).limit(201);
  const keys=row.cartId?.split(',')??[];
  if (lines.length!==provider.items.length || keys.length!==lines.length ||
    new Set(keys).size!==keys.length || new Set(lines.map(line=>line.cartId)).size!==lines.length ||
    lines.reduce((n,line)=>n+line.cartNum,0)!==row.totalNum) throw conflict();
  const uniqueIds=new Set<string>();
  const mapped=lines.map(line=>{
    if (!keys.includes(line.cartId) || line.uid!==row.uid || line.isGift || line.type || line.productType ||
      line.deliveryId || line.staffId || line.relationId || line.productId<1 || line.splitStatus || line.oldCartId ||
      line.cartNum<1 || line.refundNum<0 || line.refundNum>line.cartNum) throw conflict();
    const saved=erpObject(erpUniqueJson(line.cartInfo??''));
    const {code,unique}=erpCartIdentity(line);
    if (String(saved.id)!==line.cartId || saved.cart_num!==line.cartNum ||
      erpObject(saved.productInfo).id!==line.productId || !line.skuUnique || uniqueIds.has(unique) ||
      !provider.items.some(item=>item.externalRowId===unique && item.code===code && item.quantity===line.cartNum)) throw conflict();
    uniqueIds.add(unique);
    return {id:line.id,code,unique};
  });
  const cartRows=claim.items.map(item=>{
    const selected=mapped.find(line=>line.id===item.rowId);
    if (!selected || !input.items.some(line=>line.code===selected.code && line.externalRowId===selected.unique &&
      line.quantity===item.cartNum)) throw conflict();
    return {id:selected.id,code:selected.code,quantity:item.cartNum};
  }).sort((a,b)=>a.id-b.id);
  const scope:ErpOperationScope={providerShopId:input.shopId,storeId:0,supplierId:0,customerUid:row.uid,
    rootOrderId:id,activeOrderId:id,refundId:application.id,refundNo:input.refundNo,cartRows};
  return {scope,source:JSON.stringify([row,application,lines])};
}

// A prior pending observation remains immutable. Only an earlier processing
// version of this same physical receipt can coexist with its confirmation.
function isEarlierProcessing(row:ErpOperationRow,snapshot:ErpRuntimeSnapshot,input:ErpRefundInput,
  orders:ErpObservedOrder[],warehouse:ErpObservedReturn) {
  if (row.errorCode!=='pending_order_mapping') return false;
  const provider=erpObject(row.providerFacts?.provider);
  const versions=provider.returns;
  if(!Array.isArray(versions) || versions.length!==1) throw conflict();
  const version=erpObject(versions[0]).version;
  const ordinal=(v:unknown)=>{
    if (typeof v!=='string' || !/^[1-9][0-9]{0,15}$/.test(v) || !Number.isSafeInteger(Number(v))) throw conflict();
    return Number(v);
  };
  if (ordinal(version)>=ordinal(warehouse.version)) throw conflict();
  const priorProvider={orders,returns:[{...warehouse,status:'processing',version}]};
  const facts={callback:input,provider:priorProvider};
  if (row.connectionId!==snapshot.connection.id || row.connectionRevision!==snapshot.connection.revision ||
    row.scopeRevision!==snapshot.connection.scopeRevision || row.credentialVersion!==snapshot.credential.version ||
    row.capabilityVersion!==snapshot.connection.capabilityVersion || row.state!=='observed' ||
    row.leaseHash!==null || row.leaseExpiresAt!==null || row.paymentAdmissionId!==null ||
    row.businessResult!==null || row.completedAt!==null || erpCanonical(row.scope)!=='{}' ||
    row.businessKey!==erpSha256(erpCanonical({kind:input.kind,order:input.orderId,provider:priorProvider})) ||
    row.requestHash!==erpSha256(erpCanonical(input)) || row.observationHash!==erpSha256(erpCanonical(facts)) ||
    erpCanonical(row.providerFacts)!==erpCanonical(facts)) throw conflict();
  return true;
}

// Physical receipt is evidence for the existing refund reviewer. It cannot
// settle funds, release reservations, restore inventory or mark a refund paid.
export async function receiveErpReturn(container:Container,env:Env,snapshot:ErpRuntimeSnapshot,input:ErpRefundInput,
  orders:ErpObservedOrder[],returns:ErpObservedReturn[],observedAt:number,sourceTs:number,baseKey:string) {
  const provider=orders[0], warehouse=returns[0];
  if (orders.length!==1 || returns.length!==1 || warehouse.status!=='received' ||
    input.shopId!==snapshot.config.defaultShopId || provider.status!=='sent' ||
    provider.items.some(item=>!item.externalRowId || item.status!=='sent') ||
    input.items.some(item=>!item.externalRowId) || warehouse.items.some(item=>!item.externalRowId)) return;
  erpBinding(snapshot.connection,input.shopId,0,0);
  if (snapshot.connection.bindings.filter(b=>b.providerShopId===input.shopId).length!==1) throw conflict();
  const observation={callback:input,provider:{orders,returns}};
  return withTx(container,async tx=>{
    await erpDeadlines(tx);
    const operations=new ErpOperationService(createContainerFromDb(tx),env);
    await operations.recheck(tx,snapshot);
    const [candidate]=await tx.select({id:order.id}).from(order).where(and(eq(order.orderId,input.orderId),
      eq(order.erpOrderId,input.orderId),eq(order.erpId,input.providerOrderId))).limit(1);
    if (!candidate) {
      fresh(observedAt);
      const pendingRecord=await pendingErpOrderReview(tx,operations,snapshot,input,sourceTs,baseKey,observation);
      fresh(observedAt);
      return pendingRecord;
    }
    const id=candidate.id;
    await lockOrderSettlement(tx,id);
    // Lock the identity sets, including hidden aliases, for the short local
    // check. No network or payment provider call while holding these locks.
    await tx.execute(sql`LOCK TABLE ONLY public.store_order, ONLY public.store_order_cart_info,
      ONLY public.store_order_refund, ONLY public.store_order_fulfillment_branch IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const [assignment]=await tx.execute(sql`SELECT to_regclass('public.store_order_fulfillment_assignment') AS installed`);
    if (assignment?.installed) await tx.execute(sql`LOCK TABLE ONLY public.store_order_fulfillment_assignment IN SHARE MODE NOWAIT`);
    fresh(observedAt);
    const resolved=await resolve(tx,env,id,input,provider);
    if (!resolved) return;
    const {scope,source}=resolved;
    const mapping=await resolveErpOrderEvent(tx,snapshot,input,baseKey,observation,scope);
    const {key:businessKey,facts}=mapping;
    const receipts=()=>tx.select().from(erpOperation).where(and(eq(erpOperation.kind,'refund-receive'),
      or(sql`scope->>'refundId'=${String(scope.refundId)}`,and(eq(erpOperation.connectionId,snapshot.connection.id),
        or(eq(erpOperation.businessKey,businessKey),
          sql`provider_facts#>>'{provider,returns,0,receiptId}'=${String(warehouse.receiptId)}`,
          sql`provider_facts#>>'{callback,afterSaleId}'=${String(input.afterSaleId)}`))))).orderBy(erpOperation.id).limit(53).for('update',{noWait:true});
    const prior=await receipts();
    const candidates=prior.filter(row=>row.id!==mapping.originalId);
    const active=candidates.filter(row=>!isEarlierProcessing(row,snapshot,input,orders,warehouse));
    // Refuse oversized histories rather than silently skipping collisions.
    if (candidates.length-active.length>50 || active.length>1) throw conflict();
    const previous=active[0];
    const description=(key:string)=>`ERP 仓库已确认收货，退款待审核（${key}）`;
    const events=(key:string)=>tx.select().from(history).where(and(eq(history.oid,id),eq(history.changeType,changeType),
      eq(history.changeMessage,description(key)))).limit(2);
    if (previous) {
      const logs=await events(previous.id);
      if (previous.businessKey!==businessKey || previous.connectionId!==snapshot.connection.id ||
        previous.connectionRevision!==snapshot.connection.revision || previous.capabilityVersion!==snapshot.connection.capabilityVersion ||
        previous.credentialVersion!==snapshot.credential.version || previous.scopeRevision!==snapshot.connection.scopeRevision ||
        previous.state!=='observed' || previous.errorCode!==pending || previous.leaseHash!==null ||
        previous.leaseExpiresAt!==null || previous.paymentAdmissionId!==null || previous.businessResult!==null ||
        previous.completedAt!==null || previous.requestHash!==erpSha256(erpCanonical(input)) ||
        previous.observationHash!==erpSha256(erpCanonical(facts)) || erpCanonical(previous.providerFacts)!==erpCanonical(facts) ||
        erpCanonical(previous.scope)!==erpCanonical(scope) || logs.length!==1 ||
        logs[0].changeTime!==previous.updatedAt) throw conflict();
      fresh(observedAt);
      await mapping.verify?.();
      return {completed:false,receipt:erpOperationDto(previous)};
    }
    const admission=await operations.claim(snapshot,input.kind,businessKey,input,sourceTs,scope,facts);
    if (admission.replay) throw conflict();
    const record=await operations.pending(admission,pending);
    if (erpCanonical(record)!==erpCanonical({...admission.operation,errorCode:pending,leaseHash:null,
      leaseExpiresAt:null,updatedAt:record.updatedAt})) throw conflict();
    const event={oid:id,changeType,changeMessage:description(record.id),changeTime:record.updatedAt};
    const [written]=await tx.insert(history).values(event).returning();
    await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
    const logs=await events(record.id), final=await receipts();
    if (!written || written.id<1 || logs.length!==1 || erpCanonical(logs[0])!==erpCanonical({id:written.id,...event}) ||
      final.length!==prior.length+1 || !final.some(row=>erpCanonical(row)===erpCanonical(record)) ||
      JSON.stringify(final.filter(row=>row.id!==record.id))!==JSON.stringify(prior) ||
      (await resolve(tx,env,id,input,provider))?.source!==source) throw conflict();
    await operations.recheck(tx,snapshot);
    fresh(observedAt);
    await mapping.verify?.();
    return {completed:false,receipt:erpOperationDto(record)};
  }).catch(error=>{
    if (error instanceof BadRequestException || error instanceof ValidateException) throw conflict();
    throw error;
  });
}
