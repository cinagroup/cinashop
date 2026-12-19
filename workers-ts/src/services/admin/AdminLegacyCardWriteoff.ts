import { createHmac } from 'node:crypto';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, type Container, type DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderWriteoff as record, systemLog, systemStore } from '@/models/schema';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { calculateWriteoffLinePrice, StoreOrderWriteoffService } from '@/services/order/StoreOrderWriteoffService';
import { supplierReadSnapshot, parseSupplierSnapshot, supplierSnapshotObject } from '@/services/supplier/SupplierReadSupport';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

const grant = 'card_writeoff.manage', type = 'admin_card_writeoff', page = '门店卡项核销';
const missing = () => new NotFoundException('没有符合条件的门店卡项订单');
const conflict = () => new HttpApiException('卡项或核销回执已变化，请重新核对', 409, 409);
type Command = { request: string; code: string; version: string; line: number; quantity: number };

function authorize(actor: AdminAuthorityLiveActor) {
  if (actor.divisionId || (actor.level !== 0 && (!actor.keys.has(grant) || !hasAdminPermission(actor.keys, 'order.manage'))))
    throw new AuthException('无权核销门店卡项', ApiErrorCode.ERR_AUTH);
}

async function subject(db: DbClient, id: number, lock: boolean) {
  const query = db.select({ id: order.id, uid: order.uid, no: order.orderId, store: order.storeId, code: order.verifyCode,
    status: order.status, total: order.totalNum, revision: sql<string>`xmin::text` })
    .from(order).where(and(eq(order.id, id), gt(order.uid, 0), eq(order.paid, 1), eq(order.pid, 0),
      eq(order.shippingType, 2), gt(order.storeId, 0), eq(order.productType, 4), eq(order.supplierId, 0),
      eq(order.type, 0), eq(order.merId, 0), eq(order.divisionId, 0), eq(order.divisionAgentId, 0), eq(order.divisionStaffId, 0),
      eq(order.isDel, 0), eq(order.isSystemDel, 0), inArray(order.refundStatus, [0, 3]), eq(order.refundPrice, '0.00'),
      inArray(order.supplierAllocationStatus, [0, 2]), eq(order.deliveryType, ''), eq(order.deliveryUid, 0)));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row || !row.no || row.total < 1) throw missing();
  const stores = db.select({ id: systemStore.id }).from(systemStore).where(and(eq(systemStore.id, row.store),
    eq(systemStore.isStore, 1), eq(systemStore.isShow, 1), eq(systemStore.isDel, 0)));
  const [active] = await (lock ? stores.for('share', { noWait: true }) : stores);
  if (!active) throw missing();
  const lines = db.select({ id: cart.id, uid: cart.uid, oid: cart.oid, product: cart.productId, kind: cart.productType,
    owner: cart.type, store: cart.relationId, count: cart.cartNum, remaining: cart.writeSurplusTimes, limit: cart.writeTimes,
    start: cart.writeStart, end: cart.writeEnd, used: cart.isWriteoff, refund: cart.refundNum,
    revision: sql<string>`xmin::text`, raw: sql<string | null>`CASE WHEN octet_length(${cart.cartInfo}) <= 65536 THEN ${cart.cartInfo} END`,
  }).from(cart).where(eq(cart.oid, id)).orderBy(cart.id).limit(201);
  const list = await (lock ? lines.for('update', { noWait: true }) : lines);
  if (!list.length || list.length > 200 || list.reduce((n, line) => n + line.count, 0) !== row.total) throw missing();
  const history = await db.select({
    line: record.orderCartId, product: record.productId, quantity: sql<number>`sum(${record.writeoffNum})::bigint`,
    valid: sql<boolean>`bool_and(${record.uid}=${row.uid} AND ${record.productType}=4 AND ${record.type}=1
      AND ${record.relationId}=${row.store} AND ${record.writeoffNum}>0)`,
  }).from(record).where(eq(record.oid, id)).groupBy(record.orderCartId, record.productId).limit(201);
  const byLine = new Map(history.map(entry => [entry.line, entry]));
  if (history.length > list.length || byLine.size !== history.length) throw conflict();
  const items = list.map(line => {
    const used = byLine.get(line.id);
    if ((used && (!used.valid || used.product !== line.product)) || Number(used?.quantity ?? 0) !== line.limit - line.remaining)
      throw conflict();
    byLine.delete(line.id);
    if (line.uid !== row.uid || line.kind !== 4 || line.owner !== 1 || line.store !== row.store || line.count < 1 ||
      line.product < 1 || line.refund || line.limit < 1 || line.remaining < 0 || line.remaining > line.limit ||
      line.used !== Number(!line.remaining) || !line.raw) throw missing();
    const snapshot = parseSupplierSnapshot(line.raw, 65536), product = supplierSnapshotObject(snapshot?.productInfo);
    if (!snapshot || !product) throw missing();
    try { calculateWriteoffLinePrice(line.raw, line.limit); } catch { throw missing(); }
    const check = (value: unknown, expected: number) => {
      if (value !== undefined && value !== expected && value !== String(expected)) throw missing();
    };
    check(snapshot.uid, row.uid);
    check(snapshot.oid, id);
    check(product.id, line.product);
    for (const part of [snapshot, product]) {
      check(part.product_id, line.product);
      check(part.productId, line.product);
      check(part.supplierId, 0);
      check(part.storeId, row.store);
      check(part.productType, 4);
      check(part.supplier_id, 0);
      check(part.store_id, row.store);
      check(part.product_type, 4);
    }
    const title = product.store_name ?? product.storeName;
    if (typeof title !== 'string' || !title.trim() || title.length > 256 || /[<>\p{Cc}]/u.test(title)) throw missing();
    return { ...line, title };
  });
  if (byLine.size || (row.status === 0 && history.length) || (row.status === 5 && !history.length)
    || (row.status === 2 && items.some(item => item.remaining))) throw conflict();
  return { row, items };
}

type Subject = Awaited<ReturnType<typeof subject>>;

// Resolve settlement settings on this transaction without publishing uncommitted values to KV.
function writeoff(db: DbClient) {
  return new StoreOrderWriteoffService(createContainerFromDb(db), {
    CONFIG_KV: { async get() { return null; }, async put() {}, async delete() {} },
  });
}

export class AdminLegacyCardWriteoff {
  constructor(private readonly container: Container, private readonly env: Env, private readonly actor: AdminAuthorityActor,
    private readonly id: number) {}

  private sign(value: unknown) {
    return createHmac('sha256', this.env.APP_KEY).update(JSON.stringify([type, this.actor.id, this.actor.authVersion,
      this.actor.expiresAt, this.id, value])).digest('hex');
  }

  private async confirm(db: DbClient, state: Subject) {
    const { row, items } = state;
    if (![0, 5].includes(row.status) || !/^\d{12}$/u.test(row.code)) throw conflict();
    const matches = await db.select({ id: order.id }).from(order).where(and(eq(order.verifyCode, row.code),
      eq(order.isDel, 0), eq(order.isSystemDel, 0))).limit(2);
    if (matches.length !== 1 || matches[0].id !== row.id) throw conflict();
    const core = writeoff(db);
    const info = await core.infoByOrderId({ kind: 'admin', adminId: this.actor.id }, row.id);
    if (info.id !== row.id || info.uid !== row.uid || info.order_id !== row.no || info.cart_info.length !== items.length)
      throw conflict();
    const now = Math.floor(Date.now() / 1000);
    const options = items.filter(item => item.remaining && item.start <= now && (!item.end || item.end >= now))
      .map(item => ({ order_cart_id: item.id, title: item.title, remaining: item.remaining, write_end: item.end }));
    if (!options.length) throw new ValidateException('当前没有可核销的卡项');
    return { id: row.id, method: 'POST', action: '/adminapi/order/write/form/' + row.id,
      version: this.sign(['form', state]), items: options };
  }

  form() {
    return supplierReadSnapshot(this.container, async db => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, grant));
      const response = await this.confirm(db, await subject(db, this.id, false));
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return response;
    }).catch(adminAuthorityWriteError);
  }

  submit(input: Command) {
    const path = '/order/card/' + input.request;
    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (tx, live) => {
      authorize(live);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}),hashtext(${path}))`);
      await lockOrderSettlement(tx, this.id);
      const state = await subject(tx, this.id, true);
      const { row, items } = state;
      const line = items.find(item => item.id === input.line);
      if (!line) throw missing();
      const prior = await tx.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, path)))
        .limit(2).for('share', { noWait: true });
      const evidence = async (completed: boolean) => {
        const rows = await tx.select().from(record).where(and(eq(record.oid, row.id), eq(record.orderCartId, line.id),
          eq(record.writeoffCode, input.code))).limit(2).for('share', { noWait: true });
        const saved = rows[0];
        if (rows.length !== 1 || saved.adminId !== this.actor.id || saved.isAdmin !== 1 || saved.uid !== row.uid
          || saved.productId !== line.product || saved.productType !== 4 || saved.type !== 1 || saved.relationId !== row.store
          || saved.writeoffNum !== input.quantity || saved.writeoffPrice !== calculateWriteoffLinePrice(line.raw, input.quantity))
          throw conflict();
        return { id: saved.id, action: 'card:' + Number(completed) + ':' + this.sign([row.no, input, saved, completed]) };
      };
      const replayed = prior.length > 0;
      let completed: boolean, receipt: Awaited<ReturnType<typeof evidence>>;
      if (replayed) {
        const log = prior[0];
        if (prior.length !== 1 || log.adminId !== this.actor.id || log.page !== page || log.method !== 'POST'
          || log.storeId || log.merchantId) throw conflict();
        completed = log.action.startsWith('card:1:');
        receipt = await evidence(completed);
        if (receipt.action !== log.action) throw conflict();
      } else {
        const form = await this.confirm(tx, state);
        if (form.version !== input.version || input.code !== row.code) throw conflict();
        if (!form.items.some(item => item.order_cart_id === line.id) || input.quantity > line.remaining)
          throw new ValidateException('核销次数或有效期不符合当前卡项');
        const core = writeoff(tx);
        const result = await core.execute({ kind: 'admin', adminId: this.actor.id },
          { code: input.code, items: [{ orderCartId: line.id, quantity: input.quantity }] });
        completed = items.every(item => item.remaining === (item.id === line.id ? input.quantity : 0));
        if (result.order_id !== row.no || result.completed !== completed) throw conflict();
        receipt = await evidence(completed);
        await recordLegacyMutation(tx, { adminId: this.actor.id, type, page, method: 'POST', path, action: receipt.action });
        const after = await subject(tx, row.id, true);
        if (after.row.no !== row.no || after.row.uid !== row.uid || after.row.store !== row.store ||
          after.row.status !== (completed ? 2 : 5) || (completed ? after.row.code !== '' :
            !/^\d{12}$/u.test(after.row.code) || after.row.code === row.code) ||
          after.items.length !== items.length || after.items.some((item, i) => item.id !== items[i].id ||
            item.product !== items[i].product || item.limit !== items[i].limit || item.raw !== items[i].raw ||
            item.remaining !== items[i].remaining - (item.id === line.id ? input.quantity : 0)) ||
          (await evidence(completed)).action !== receipt.action) throw conflict();
      }
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, grant));
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
      return { id: row.id, record_id: receipt.id, order_cart_id: input.line, quantity: input.quantity, completed, replayed };
    });
  }
}
