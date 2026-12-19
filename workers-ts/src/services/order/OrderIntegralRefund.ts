import { createHmac } from 'node:crypto';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderRefund as refund, storeOrderRefundPayment as payment,
  user, userBill as bill } from '@/models/schema';
import { excludeDelegatedOrders, selfOperatedOrderScope, verifySelfOperatedOrderContents } from '../admin/AdminSelfOperatedOrderScope';
import { activeSupplierParcelVersion, independentSupplierParcel } from '../admin/AdminSupplierTrackingScope';
import { HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';

export const integralConflict = () => new HttpApiException('退款、抵扣积分或账单已变化，请重新核对', 409, 409);
const unavailable = () => new NotFoundException('没有可核对的退款订单');
const returnedType = 'pay_product_integral_back';
const max = 2147483647;
type Scope = 'platform' | 'supplier' | { supplierId: number };
type Actor = { id: number; authVersion: string; expiresAt: number };

function points(value: string) {
  if (!/^(0|[1-9]\d{0,9})\.00$/u.test(value) || Number(value) > max) throw integralConflict();
  return Number(value);
}
function cents(value: string) {
  if (!/^(0|[1-9]\d{0,9})\.\d{2}$/u.test(value)) throw integralConflict();
  return Number(value.replace('.', ''));
}
const validNo = (value: string) => /^[a-zA-Z0-9_-]{1,32}$/u.test(value) && value !== '0';
const version = sql<string>`xmin::text`;

// A whole, standalone parcel has an unambiguous discount ceiling. Never
// apportion split payments, reverse earned points or refund a points purchase.
async function evidence(tx: DbClient, env: Env, id: number, scope: Scope, lock: boolean) {
  const target = scope === 'platform' ? selfOperatedOrderScope([id]) : and(independentSupplierParcel(id),
    typeof scope === 'object' ? eq(order.supplierId, scope.supplierId) : undefined, inArray(order.deliveryType, ['', 'express']));
  const orders = tx.select({ id: order.id, uid: order.uid, no: order.orderId, supplierId: order.supplierId, total: order.totalNum,
    price: order.payPrice, channel: order.payType, paidAt: order.payTime, used: order.useIntegral, back: order.backIntegral, version,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${order})-'back_integral')::text,'UTF8')),'hex')` })
    .from(order).where(and(target, eq(order.divisionId, 0), eq(order.divisionAgentId, 0), eq(order.divisionStaffId, 0),
      eq(order.paid, 1), eq(order.refundStatus, 2), eq(order.refundType, 6), eq(order.payIntegral, 0),
      sql`${order.refundPrice}=${order.payPrice} AND ${order.deductionPrice}>0`));
  const [o] = await (lock ? orders.for('update', { noWait: true }) : orders);
  if (!o || !validNo(o.no) || o.total < 1 || o.uid < 1 || o.paidAt < 1 || !['yue', 'weixin', 'alipay'].includes(o.channel)) throw unavailable();
  const used = points(o.used), back = points(o.back), paid = cents(o.price);
  if (!used || back > used || paid < 1) throw integralConflict();
  await excludeDelegatedOrders(tx, [id], env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined, integralConflict);
  const applications = tx.select({ id: refund.id, no: refund.orderId, uid: refund.uid, supplier: refund.supplierId,
    store: refund.storeId, canceled: refund.isCancel, deleted: refund.isDel, type: refund.refundType, quantity: refund.refundNum,
    requested: refund.refundPrice, amount: refund.refundedPrice, time: refund.refundedTime, version })
    .from(refund).where(eq(refund.storeOrderId, id)).orderBy(refund.id).limit(101);
  const rows = await (lock ? applications.for('share', { noWait: true }) : applications);
  if (!rows.length || rows.length > 100 || rows.some(r => r.id < 1 || r.uid !== o.uid || r.supplier !== o.supplierId || r.store !== 0
    || r.canceled || r.deleted || r.type !== 6 || r.quantity < 1 || r.time < o.paidAt || !validNo(r.no) || r.no === String(id)
    || r.no === o.no || r.requested !== r.amount || cents(r.amount) < 1)
    || new Set(rows.map(r => r.no)).size !== rows.length || rows.reduce((n, r) => n + r.quantity, 0) !== o.total
    || rows.reduce((n, r) => n + cents(r.amount), 0) !== paid) throw integralConflict();
  const parcels = tx.select({ id: cart.id, quantity: cart.cartNum, refunded: cart.refundNum, gift: cart.isGift, version })
    .from(cart).where(eq(cart.oid, id)).orderBy(cart.id).limit(201);
  const lines = await (lock ? parcels.for('share', { noWait: true }) : parcels);
  if (!lines.length || lines.length > 200 || lines.some(c => c.id < 1 || c.gift || c.quantity !== c.refunded)) throw integralConflict();
  const owner = scope === 'platform' ? null : await activeSupplierParcelVersion(tx, o, lock);
  if (scope === 'platform') await verifySelfOperatedOrderContents(tx, o, integralConflict);

  const payments = tx.select({ id: payment.id, refundId: payment.refundId, order: payment.storeOrderId, provider: payment.provider,
    number: payment.outRefundNo, state: payment.providerStatus, amount: payment.requestAmount, total: payment.totalAmount, version })
    .from(payment).where(or(eq(payment.storeOrderId, id), inArray(payment.refundId, rows.map(r => r.id)))).orderBy(payment.id).limit(101);
  const confirmations = await (lock ? payments.for('share', { noWait: true }) : payments);
  const accounts = tx.select({ integral: user.integral, version,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${user})-'integral')::text,'UTF8')),'hex')` })
    .from(user).where(and(eq(user.uid, o.uid), eq(user.status, 1), eq(user.isDel, 0), isNull(user.deleteTime)));
  const [account] = await (lock ? accounts.for('update', { noWait: true }) : accounts);
  if (!account || account.integral < 0 || account.integral + used - back > max) throw integralConflict();

  // The settlement service accepts both order ID and refund number as return links.
  const links = [String(id), o.no, ...rows.map(r => r.no)];
  const bills = tx.select({ id: bill.id, link: bill.linkId, category: bill.category, type: bill.type, event: bill.eventKey,
    pm: bill.pm, status: bill.status, number: bill.number, version }).from(bill)
    .where(and(eq(bill.uid, o.uid), inArray(bill.linkId, links),
      or(eq(bill.category, 'integral'), inArray(bill.type, [returnedType, 'pay_product_refund'])))).orderBy(bill.id).limit(513);
  const ledger = await (lock ? bills.for('share', { noWait: true }) : bills);
  if (ledger.length > 512 || ledger.some(b => b.id < 1 || b.status !== 1)) throw integralConflict();
  const wallet = ledger.filter(b => b.type === 'pay_product_refund');
  if (o.channel === 'yue') {
    if (confirmations.length || wallet.length !== rows.length || rows.some(r => !wallet.some(b => b.link === r.no
      && b.category === 'now_money' && b.pm === 1 && b.number === r.amount))) throw integralConflict();
  } else if (wallet.length || confirmations.length !== rows.length || rows.some(r => !confirmations.some(p => p.id > 0
    && p.refundId === r.id && p.order === id && p.provider === (o.channel === 'weixin' ? 'wechat' : 'alipay')
    && p.state === 'SUCCESS' && p.number === 'CNSR' + r.id && p.amount === cents(r.amount) && p.total === paid))) throw integralConflict();

  const debits = ledger.filter(b => b.type === 'deduction');
  if (debits.length !== 1 || debits[0].category !== 'integral' || debits[0].pm !== 0 || debits[0].link !== String(id)
    || debits[0].event !== 'order_integral_deduction' || points(debits[0].number) !== used) throw integralConflict();
  const returns = ledger.filter(b => b.type === returnedType);
  if (returns.some(b => b.pm !== 1 || b.category !== 'integral' || b.event !== returnedType || b.link === o.no || !points(b.number))
    || returns.reduce((n, b) => n + points(b.number), 0) !== back
    || ledger.some(b => !['pay_product_refund', 'deduction', returnedType].includes(b.type)
      && !(b.type === 'gain' && b.pm === 1 && ['pay_give_integral', 'order_give_integral'].includes(b.event))
      && !(b.type === 'integral_refund' && b.pm === 0))) throw integralConflict();
  return { o, rows, lines, owner, confirmations, account, ledger, used, back, remaining: used - back };
}

type Evidence = Awaited<ReturnType<typeof evidence>>;
export async function reviewIntegralRefund(tx: DbClient, env: Env, id: number, scope: Scope, actor: Actor, lock = false) {
  const source = await evidence(tx, env, id, scope, lock);
  if (source.remaining < 1) throw integralConflict();
  const revision = createHmac('sha256', env.APP_KEY).update(JSON.stringify(['order.discount.return.v1', scope,
    actor.id, actor.authVersion, actor.expiresAt, source])).digest('hex');
  return { source, revision };
}

export function integralConfirmation(input: Record<string, unknown>) {
  const { revision, integral } = input;
  if (Object.keys(input).length !== 2 || typeof revision !== 'string' || !/^[0-9a-f]{64}$/u.test(revision)
    || typeof integral !== 'number' || !Number.isSafeInteger(integral) || integral < 1 || integral > max)
    throw new ValidateException('请核对退积分数量和表单版本');
  return { revision, integral };
}

// The caller holds the quoted rows through receipt insertion and verification.
export async function returnDiscountPoints(tx: DbClient, env: Env, scope: Scope, before: Evidence) {
  const { o, account, remaining, used } = before;
  const balance = account.integral + remaining;
  const [member] = await tx.update(user).set({ integral: balance }).where(and(eq(user.uid, o.uid),
    eq(user.integral, account.integral))).returning({ id: user.uid });
  const [saved] = await tx.update(order).set({ backIntegral: String(used) }).where(and(eq(order.id, o.id),
    eq(order.backIntegral, o.back))).returning({ id: order.id });
  if (!member || !saved) throw integralConflict();
  const entry = { uid: o.uid, linkId: String(o.id), pm: 1, title: '下单抵扣积分回退', category: 'integral',
    type: returnedType, eventKey: returnedType, number: remaining.toFixed(2), balance: balance.toFixed(2),
    mark: `订单 ${o.no} 退款，补退抵扣积分 ${remaining}`, status: 1, addTime: Math.floor(Date.now() / 1000), take: 0, frozenTime: 0 };
  const [written] = await tx.insert(bill).values(entry).returning({ id: bill.id });
  if (!written || written.id < 1) throw integralConflict();
  return { billId: written.id, async verify() {
    const after = await evidence(tx, env, o.id, scope, false);
    const [row] = await tx.select().from(bill).where(eq(bill.id, written.id));
    const expected = { ...before, back: used, remaining: 0, account: { ...account, integral: balance, version: after.account.version },
      o: { ...o, back: used.toFixed(2), version: after.o.version } };
    const unchanged = { ...after, ledger: after.ledger.filter(b => b.id !== written.id) };
    if (!row || (Object.keys(entry) as (keyof typeof entry)[]).some(key => row[key] !== entry[key])
      || JSON.stringify(expected) !== JSON.stringify(unchanged)) throw integralConflict();
  } };
}
