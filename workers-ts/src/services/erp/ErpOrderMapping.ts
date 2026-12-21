import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { erpOperation, type ErpOperationScope } from '@/models/erp';
import { storeOrder as order, storeOrderCartInfo as cart } from '@/models/schema';
import { erpConflict } from './ErpConnectionPolicy';
import type { ErpDeliverInput } from './ErpInput';
import { ERP_OPERATION_LOCK, type ErpRuntimeSnapshot } from './ErpOperationService';
import { ERP_HASH, erpCanonical, erpSha256 } from './ErpProtocol';

const conflict = () => erpConflict('ERP 待匹配订单与原始观察不一致');
type Input = ErpDeliverInput;

// A late link must be the only change to the original paid order. Do not
// attach historical observations without this witness to a newly created or
// recycled local order. Never retain the buyer's raw order data in ERP facts.
async function localOrderHash(tx: DbClient, snapshot: ErpRuntimeSnapshot, input: Input, mappedId?: number) {
  if (!ERP_HASH.test(snapshot.authorizationHash)) return;
  const matches = await tx.select().from(order).where(or(eq(order.orderId, input.orderId),
    eq(order.erpOrderId, input.orderId), eq(order.erpId, input.providerOrderId))).limit(2).for('share', { noWait: true });
  if (matches.length !== 1) return;
  const row = matches[0];
  if (row.orderId !== input.orderId || row.id < 1 || row.pid || row.paid !== 1 || row.payTime <= 0 ||
    row.uid <= 0 || row.storeId || row.merId || row.supplierId || row.type || row.productType ||
    row.shippingType !== 1 || row.supplierAllocationStatus !== 2 || row.isDel || row.isSystemDel ||
    row.status !== 0 || row.refundStatus || row.refundType) return;
  if (mappedId === undefined ? row.erpId !== 0 || row.erpOrderId !== '' :
    row.id !== mappedId || row.erpId !== input.providerOrderId || row.erpOrderId !== input.orderId) return;
  const [blocked] = await tx.execute(sql`SELECT 1 WHERE
    EXISTS (SELECT 1 FROM public.store_order WHERE pid=${row.id})
    OR EXISTS (SELECT 1 FROM public.store_order_cart_info WHERE oid=${row.id}
      HAVING count(*) NOT BETWEEN 1 AND 200 OR max(octet_length(cart_info))>65536
      OR sum(octet_length(cart_info))>8388608)
    OR EXISTS (SELECT 1 FROM public.store_order_refund WHERE store_order_id=${row.id})`);
  if (blocked) return;
  const lines = await tx.select().from(cart).where(eq(cart.oid, row.id)).orderBy(cart.id).limit(201).for('share', { noWait: true });
  if (!lines.length || lines.length > 200) return;
  return erpSha256(erpCanonical({ authorization: snapshot.authorizationHash,
    order: { ...row, erpId: 0, erpOrderId: '' }, lines }));
}

// The 0181 transition guard forbids rewriting an observation's scope.
// Serialize on the original business key. A verified link gets one separate
// receipt whose immutable facts bind the complete, released observation.
export async function resolveErpOrderEvent(tx: DbClient, snapshot: ErpRuntimeSnapshot, input: Input,
  base: string, facts: Record<string, unknown>, scope?: ErpOperationScope) {
  const connection = snapshot.connection, kind = input.kind, linkedKey = 'mapped:' + base;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${ERP_OPERATION_LOCK},hashtext(${connection.id+':'+kind+':'+base}))`);
  const read = () => tx.select().from(erpOperation).where(and(eq(erpOperation.connectionId, connection.id),
    eq(erpOperation.kind, kind), inArray(erpOperation.businessKey, [base, linkedKey]))).limit(3).for('update', { noWait: true });
  const rows = await read();
  const parent = rows.find(row => row.businessKey === base), linked = rows.find(row => row.businessKey === linkedKey);
  if (rows.length !== Number(!!parent) + Number(!!linked)) throw conflict();
  if (!linked && (!scope || !parent || erpCanonical(parent.scope) !== '{}')) {
    const hash = !scope && (!parent || parent.providerFacts?.localOrderHash)
      ? await localOrderHash(tx, snapshot, input) : undefined;
    return { key: base, facts: hash ? { ...facts, localOrderHash: hash } : facts };
  }
  const hash = parent?.providerFacts?.localOrderHash;
  if (!parent || typeof hash !== 'string' || !ERP_HASH.test(hash) ||
      parent.state !== 'observed' || parent.errorCode !== 'pending_order_mapping' ||
      parent.connectionRevision !== connection.revision || parent.scopeRevision !== connection.scopeRevision ||
      parent.capabilityVersion !== connection.capabilityVersion || parent.credentialVersion !== snapshot.credential.version ||
      parent.leaseHash !== null || parent.leaseExpiresAt !== null || parent.providerEventId !== null ||
      parent.completedAt !== null || parent.paymentAdmissionId !== null || parent.businessResult !== null ||
      parent.attemptCount < 1 || parent.attemptCount >= 100 || parent.receivedAt !== parent.createdAt ||
      parent.observedAt !== parent.createdAt || parent.updatedAt < parent.createdAt || parent.updatedAt > Math.floor(Date.now()/1000) ||
      erpCanonical(parent.scope) !== '{}' || parent.requestHash !== erpSha256(erpCanonical(input)) ||
      parent.observationHash !== erpSha256(erpCanonical(parent.providerFacts)) ||
      erpCanonical(parent.providerFacts) !== erpCanonical({ ...facts, localOrderHash: hash })) throw conflict();
  if (scope) {
    if (!scope.activeOrderId || await localOrderHash(tx, snapshot, input, scope.activeOrderId) !== hash) throw conflict();
  } else if (!linked || linked.state !== 'business_committed') throw conflict();
  const mappingHash = erpSha256(erpCanonical(parent));
  if (linked && linked.providerFacts?.mappingHash !== mappingHash) throw conflict();
  return { key: linkedKey, facts: { ...facts, mappingHash }, originalId: parent.id,
    async verify() {
      const final = await read();
      if (final.length !== 2 || !final.some(row => erpCanonical(row) === erpCanonical(parent)) ||
        !final.some(row => row.businessKey === linkedKey && row.providerFacts?.mappingHash === mappingHash)) throw conflict();
    } };
}
