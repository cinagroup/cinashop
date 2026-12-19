import { createHmac } from 'node:crypto';
import { and, eq, like, sql } from 'drizzle-orm';
import { PgTransaction } from 'drizzle-orm/pg-core';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderInvoice as invoice, systemLog } from '@/models/schema';
import { storeOrderInvoiceEvidence as evidence } from '@/models/schema/invoice_evidence';
import { supplierInvoiceBinding } from '@/services/admin/AdminSupplierInvoiceGuard';
import { invoiceEvidenceReady, processInput } from '@/services/order/InvoiceProcessing';
import { assertInvoiceWriteEvidence, invoiceWriteAmount, lockSingleOrderInvoice } from '@/services/order/InvoiceWriteGuard';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { readSupplierOrderInvoiceReview } from './SupplierOrderInvoiceReview';
import { supplierInvoiceProcessGrants } from './SupplierPermissionService';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

const path = '/supplierapi/order/invoice/set/';
const type = 'supplier_invoice_process';
const page = '本店发票状态处理';
const conflict = () => new HttpApiException('发票申请、订单或处理回执已变化，请重新核对', 409, 409);
const unavailable = () => new ServiceUnavailableException('本店发票历史保护暂不可用');
const authorize = (db: DbClient, actor: SupplierVideoActor) => assertSupplierVideoAuthority(db, actor, supplierInvoiceProcessGrants);

function signature(secret: string, values: unknown[]) {
  if (!secret?.trim()) throw unavailable();
  return createHmac('sha256', secret).update(JSON.stringify([type, ...values])).digest('hex');
}

// Use the same leaf, parent, owner and cart checks as the platform's delegated
// operation. No Admin identity, request-selected supplier or cross-store lookup.
async function target(db: DbClient, actor: SupplierVideoActor, id: number, lock: boolean) {
  const binding = await supplierInvoiceBinding(db, { actor, supplierId: actor.supplierId }, id, false);
  const [reference] = await db.select({ pid: order.pid }).from(order)
    .where(and(eq(order.id, binding.orderId), eq(order.supplierId, actor.supplierId)));
  if (!reference) throw new NotFoundException('本店发票申请不存在');
  if (lock) {
    // Settlement always locks the payment root before the fulfillment child.
    const root = reference.pid || binding.orderId;
    await lockOrderSettlement(db, root);
    const [parent] = await db.select({ id: order.id }).from(order).where(eq(order.id, root)).for('update');
    if (!parent) throw conflict();
    if (root !== binding.orderId) await lockOrderSettlement(db, binding.orderId);
  }
  const query = db.select().from(order).where(and(eq(order.id, binding.orderId), eq(order.supplierId, actor.supplierId)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row || row.pid !== reference.pid || row.uid <= 0) throw conflict();
  return row;
}

async function review(db: DbClient, actor: SupplierVideoActor, id: number, key: string,
  row: typeof order.$inferSelect, lock: boolean) {
  if (!await invoiceEvidenceReady(db)) throw unavailable();
  const amount = await invoiceWriteAmount(db, row, !lock);
  if (lock && (await lockSingleOrderInvoice(db, row)).id !== id) throw conflict();
  const [item] = await db.select({ record: invoice, version: sql<string>`xmin::text` }).from(invoice)
    .where(and(eq(invoice.id, id), eq(invoice.orderId, row.id), eq(invoice.uid, row.uid), eq(invoice.isDel, 0)));
  if (!item) throw conflict();
  const binding = await supplierInvoiceBinding(db, { actor, supplierId: actor.supplierId }, id, lock);
  const application = await readSupplierOrderInvoiceReview(db, row);
  if (binding.orderId !== row.id || application.state !== 'recorded' || application.record?.id !== id
    || application.record.archived) throw conflict();
  assertInvoiceWriteEvidence(row, item.record, amount);
  const [history] = await db.select({ ready: sql<boolean>`
    EXISTS (SELECT 1 FROM ${evidence} e WHERE e.invoice_id=${id} AND e.order_id=${row.id} AND e.uid=${row.uid}
      AND e.kind='created' AND e.document_number='' AND e.snapshot::jsonb->'invoice'->>'category'='order')
    AND NOT EXISTS (SELECT 1 FROM ${evidence} e WHERE e.invoice_id=${id} AND e.kind='unverified')
    AND (${item.record.isInvoice}<>1 OR EXISTS (SELECT 1 FROM ${evidence} e WHERE e.invoice_id=${id}
      AND e.order_id=${row.id} AND e.uid=${row.uid} AND e.kind='issued' AND e.document_number=${item.record.invoiceNumber}))` })
    .from(sql`(values (1)) probe(n)`);
  if (!history?.ready) throw unavailable();
  const revision = signature(key, ['review', actor.supplierId, actor.id, actor.authVersion, actor.expiresAt,
    binding.version, item.version, item.record, amount]);
  return { revision, amount, record: item.record, binding: binding.version };
}

export async function supplierInvoiceForm(db: DbClient, actor: SupplierVideoActor, id: number, key: string) {
  await authorize(db, actor);
  const row = await target(db, actor, id, false);
  const { revision, amount, record } = await review(db, actor, id, key, row, false);
  await authorize(db, actor);
  return { action: path + id, method: 'POST', revision, expected_amount: amount, requires_request_id: true,
    is_invoice: record.isInvoice, invoice_number: record.invoiceNumber, remark: record.remark };
}

export async function processSupplierInvoice(container: Container, actor: SupplierVideoActor, id: number, key: string,
  body: Record<string, unknown>) {
  if (container.db instanceof PgTransaction) throw new ValidateException('发票操作需要独立事务');
  const command = processInput(body);
  const { supplierId, id: adminId } = actor;
  const prefix = 'v1:' + command.requestId + ':';
  return withTx(container, async db => {
    await db.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED`);
    await db.execute(sql`SET LOCAL lock_timeout='2s'`);
    await db.execute(sql`SET LOCAL statement_timeout='5s'`);
    await db.execute(sql`LOCK TABLE ONLY public.system_admin, ONLY public.system_supplier,
      ONLY public.system_role, ONLY public.system_menus IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    await authorize(db, actor);
    await db.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${[type, supplierId, adminId, prefix].join('/')}))`);
    const row = await target(db, actor, id, true);
    const action = prefix + signature(key, ['receipt', supplierId, adminId, id, row.id, row.uid, command]);
    const result = { id, order_id: row.id, request_id: command.requestId, receipt_is_invoice: command.isInvoice, committed: true };
    async function receipt() {
      const entries = await db.select().from(systemLog).where(and(eq(systemLog.merchantId, supplierId),
        eq(systemLog.adminId, adminId), eq(systemLog.type, type), like(systemLog.action, prefix + '%'))).limit(2);
      const first = entries[0];
      if (!first) return null;
      if (entries.length !== 1 || first.action !== action || first.path !== path + id || first.method !== 'POST'
        || first.page !== page || first.storeId !== 0 || first.addTime <= 0 || first.id <= 0) throw conflict();
      return first;
    }
    if (await receipt()) {
      const current = await supplierInvoiceBinding(db, { actor, supplierId }, id, true);
      if (current.orderId !== row.id) throw conflict();
      await authorize(db, actor);
      return { ...result, replayed: true };
    }
    const before = await review(db, actor, id, key, row, true);
    if (command.revision !== before.revision) throw conflict();
    const changes = { isInvoice: command.isInvoice, invoiceNumber: command.invoiceNumber, remark: command.remark };
    const now = Math.floor(Date.now() / 1000);
    const changed = before.record.isInvoice !== changes.isInvoice || before.record.invoiceNumber !== changes.invoiceNumber
      || before.record.remark !== changes.remark;
    const intended = { ...before.record, ...changes, invoiceTime: changed ? now : before.record.invoiceTime };
    if (changed) {
      const updated = await db.update(invoice).set({ ...changes, invoiceTime: intended.invoiceTime })
        .where(and(eq(invoice.id, id), eq(invoice.orderId, row.id), eq(invoice.uid, row.uid), eq(invoice.isDel, 0)))
        .returning({ id: invoice.id });
      if (updated.length !== 1) throw conflict();
    }
    const [log] = await db.insert(systemLog).values({ adminId, merchantId: supplierId, path: path + id, page,
      type, method: 'POST', action, addTime: now }).returning({ id: systemLog.id });
    await db.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
    const stored = await receipt();
    const after = await review(db, actor, id, key, row, true);
    if (!stored || stored.id !== log?.id || stored.addTime !== now || before.binding !== after.binding
      || JSON.stringify(intended) !== JSON.stringify(after.record)) throw conflict();
    await authorize(db, actor);
    return { ...result, replayed: false };
  }).catch(error => {
    let cause: unknown = error;
    for (let depth = 0; depth < 6 && cause && typeof cause === 'object'; depth++) {
      const code = 'code' in cause ? String(cause.code) : '';
      if (['55P03', '40P01', '40001'].includes(code)) throw conflict();
      if (['57014', '42P01', '42501', '42703'].includes(code)) throw unavailable();
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    throw error;
  });
}
