import { and, desc, eq, gt, gte, sql } from 'drizzle-orm';
import { createContainerFromDb, type Container, type DbClient } from '@/lib/di';
import { storeOrder, storeOrderCartInfo, storeOrderWriteoff } from '@/models/schema';
import { StoreOrderWriteoffService } from '@/services/order/StoreOrderWriteoffService';
import { boundedOrderCartRows, parseSupplierSnapshot, supplierReadSnapshot, supplierSnapshotObject } from '@/services/supplier/SupplierReadSupport';
import type { SystemConfigEnv } from '@/services/system/SystemConfigService';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { legacyOrderParentMatches } from './AdminLegacyOrderReadSupport';
import { projectAdminWriteoffRecord, type AdminWriteoffRecordsInput } from './AdminMobileOrderOperationService';

const maxSnapshot = 65_536;

function publicImage(input: unknown) {
  if (typeof input !== 'string' || input.length > 2048 || /[\s\\%?#\p{Cc}]/u.test(input)
    || !/^(?:\/(?!\/)|https:\/\/)/iu.test(input)) return '';
  try {
    const url = new URL(input, 'https://public.invalid');
    return url.username || url.password || /(?:^|\.)r2\.cloudflarestorage\.com$/iu.test(url.hostname)
      || /^\/(?:api\/assets|r2|attachments)(?:\/|$)/iu.test(url.pathname) ? '' : input;
  } catch { return ''; }
}

type Cart = Awaited<ReturnType<typeof boundedOrderCartRows>>[number];

// Both the mobile history and the desktop preview consume a display projection.
// Never copy raw sku, product, virtual delivery, or operator data into a reply.
function display(cart: Cart) {
  if (![0, 4].includes(cart.productType) || ![0, 4].includes(cart.orderProductType)) return null;
  const snapshot = parseSupplierSnapshot(cart.cartInfo, maxSnapshot);
  const product = supplierSnapshotObject(snapshot?.productInfo) ?? supplierSnapshotObject(snapshot?.product);
  const attr = supplierSnapshotObject(product?.attrInfo) ?? supplierSnapshotObject(snapshot?.sku);
  for (const [value, expected] of [[product?.id, cart.productId], [snapshot?.product_id, cart.productId],
    [snapshot?.productId, cart.productId], [snapshot?.uid, cart.uid], [snapshot?.oid, cart.oid]]) {
    if (value != null && value !== expected && value !== String(expected)) throw new ValidateException('核销商品快照归属错误');
  }
  const name = product?.store_name ?? product?.storeName;
  const image = publicImage(product?.image);
  const price = product?.price ?? snapshot?.truePrice;
  return {
    store_name: typeof name === 'string' && name.length <= 512 && !/[\p{Cc}]/u.test(name) ? name : '',
    image, price: (typeof price === 'string' || typeof price === 'number') && /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/u.test(String(price))
      ? String(price) : '0.00',
    ...(attr ? { attrInfo: { image: publicImage(attr.image ?? image) } } : {}),
  };
}

async function subject(db: DbClient, id: number) {
  const [order] = await db.select({ id: storeOrder.id, uid: storeOrder.uid, orderId: storeOrder.orderId,
    supplier: storeOrder.supplierId, store: storeOrder.storeId, refundType: storeOrder.refundType,
    deliveryType: storeOrder.deliveryType, productType: storeOrder.productType,
  }).from(storeOrder).where(and(eq(storeOrder.id, id), gt(storeOrder.uid, 0), gte(storeOrder.pid, 0),
    eq(storeOrder.isDel, 0), eq(storeOrder.isSystemDel, 0), gte(storeOrder.supplierId, 0),
    gte(storeOrder.storeId, 0), legacyOrderParentMatches)).limit(1);
  if (!order) throw new NotFoundException('核销订单不存在');
  const rows = await boundedOrderCartRows(db, [order], maxSnapshot, 200);
  // As in desktop split-cart reads, zero ownership is only a legacy fallback
  // for a whole order. Do not mix unbound rows into an explicitly owned order.
  const allLegacy = rows.every(row => row.type === 0 && row.relationId === 0);
  const carts = new Map(rows.map(row => {
    const owned = row.type === 1 ? order.store > 0 && row.relationId === order.store
      : (row.type === 2 || (row.type === 0 && row.relationId > 0)) ? order.supplier > 0 && row.relationId === order.supplier
      : row.type === 0 && row.relationId === 0 && !order.store && !order.supplier;
    if (row.uid !== order.uid || row.oid !== id || row.productId <= 0 || row.oversized || (!allLegacy && !owned))
      throw new ValidateException('核销商品归属错误或明细过大');
    return [row.id, { cartId: row.cartId, cartNum: row.cartNum,
      productId: row.productId, productType: row.productType, display: display(row) }] as const;
  }));
  return { order, carts };
}

export class AdminLegacyOrderWriteoffService {
  constructor(private readonly container: Container, private readonly env: SystemConfigEnv, private readonly actor: AdminAuthorityActor) {}

  private snapshot<T>(permission: 'order.view' | 'order.manage', read: (db: DbClient) => Promise<T>) {
    assertAdminAuthoritySession(this.actor);
    return supplierReadSnapshot(this.container, async db => {
      await loadAdminAuthorityReadActor(db, this.actor, permission);
      const result = await read(db);
      await loadAdminAuthorityReadActor(db, this.actor, permission);
      return result;
    }).catch(adminAuthorityWriteError);
  }

  records(id: number, input: AdminWriteoffRecordsInput) {
    return this.snapshot('order.view', async db => {
      const { order, carts } = await subject(db, id);
      const w = storeOrderWriteoff, c = storeOrderCartInfo;
      const card = input.productType === 4;
      const where = and(eq(w.oid, id), card ? eq(w.productType, 4) : undefined);
      // Validate even off-page rows before returning a total or a partial list.
      const [summary] = await db.select({ total: sql<number>`count(*)::int`, matched: sql<number>`count(${c.id})::int` })
        .from(w).leftJoin(c, and(eq(c.id, w.orderCartId), eq(c.oid, w.oid), eq(c.uid, w.uid), eq(w.uid, order.uid),
          eq(c.productId, w.productId), eq(c.productType, w.productType), eq(c.type, w.type),
          eq(c.relationId, w.relationId), gt(w.writeoffNum, 0))).where(where);
      if (summary.total !== summary.matched) throw new ValidateException('核销记录与订单商品归属不一致');
      const rows = await db.select({
        id: w.id, orderCartId: w.orderCartId, productId: w.productId, productType: w.productType,
        writeoffNum: w.writeoffNum, writeoffPrice: w.writeoffPrice,
        formattedTime: sql<string>`CASE WHEN ${w.addTime}>0 THEN to_char(to_timestamp(${w.addTime}) AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI') ELSE '' END`,
      }).from(w).where(where).orderBy(desc(w.addTime), desc(w.id)).limit(input.limit).offset((input.page - 1) * input.limit);
      const list = rows.map(row => {
        const line = carts.get(row.orderCartId);
        if (!line) throw new ValidateException('核销商品不存在');
        const productInfo = !card && line.display;
        return projectAdminWriteoffRecord({ ...row, cartInfo: productInfo ? JSON.stringify({ productInfo }) : null }, !!productInfo);
      });
      return { count: card ? 0 : summary.total, list, time: card ? [] : [...new Set(list.map(item => item.time_key))] };
    });
  }

  cartInfo(id: number) {
    return this.snapshot('order.manage', async db => {
      const { order, carts } = await subject(db, id);
      if (!carts.size || ![0, 4].includes(order.productType) || order.deliveryType === 'fictitious' || order.refundType === 6
        || [...carts.values()].some(line => !line.display || !line.cartId || line.cartNum <= 0))
        throw new ValidateException('当前订单商品不可核销');
      // Bound the full-row reads used by the shared preview. Check uniqueness
      // in SQL, then resolve only the requested primary key, never another
      // order that happens to share its code.
      const [eligible] = await db.select({ id: storeOrder.id }).from(storeOrder).where(and(eq(storeOrder.id, id),
        sql`${storeOrder.verifyCode} ~ '^[0-9]{12}$' AND NOT EXISTS (
          SELECT 1 FROM public.store_order other WHERE other.id <> ${storeOrder.id}
          AND other.verify_code = ${storeOrder.verifyCode} AND other.is_del = 0 AND other.is_system_del = 0)`,
        sql`coalesce(octet_length(${storeOrder.cartId})::bigint,0) + coalesce(octet_length(${storeOrder.virtualInfo}),0)
          + coalesce(octet_length(${storeOrder.customForm}),0) + coalesce(octet_length(${storeOrder.promotionsGive}),0)
          + coalesce(octet_length(${storeOrder.giveCoupon}),0) + coalesce(octet_length(${storeOrder.expressDump}),0)
          + coalesce(octet_length(${storeOrder.refundReasonWapImg}),0) <= 262144`,
        sql`NOT EXISTS (SELECT 1 FROM public.store_order_cart_info line WHERE line.oid = ${storeOrder.id}
          AND coalesce(octet_length(line.cart_info)::bigint,0) + coalesce(octet_length(line.promotions_id),0) > 65536)`)).limit(1);
      if (!eligible) throw new ValidateException('订单明细或核销码需核对');
      const result = await new StoreOrderWriteoffService(createContainerFromDb(db), this.env)
        .infoByOrderId({ kind: 'admin', adminId: this.actor.id }, id);
      if (result.id !== id || result.order_id !== order.orderId || result.uid !== order.uid || result.cart_info.length !== carts.size)
        throw new ValidateException('核销订单信息不一致');
      const cart_info = result.cart_info.map(row => {
        const line = carts.get(row.id);
        if (!line?.display || line.cartId !== row.cart_id || line.productId !== row.product_id || line.productType !== row.product_type
          || row.write_surplus_times < 0 || row.write_surplus_times > row.write_times)
          throw new ValidateException('核销商品信息不一致');
        return {
          id: row.id, cart_id: row.cart_id, cart_num: row.cart_num, product_id: row.product_id, product_type: row.product_type,
          write_times: row.write_times, write_surplus_times: row.write_surplus_times, surplus_num: row.surplus_num,
          is_writeoff: row.is_writeoff, write_start: row.write_start, write_end: row.write_end,
          cart_info: { productInfo: line.display, product: { storeName: line.display.store_name } },
        };
      });
      return {
        id, order_id: result.order_id, store_id: result.store_id, shipping_type: result.shipping_type,
        delivery_type: result.delivery_type, actor_kind: result.actor_kind, real_name: result.real_name, user_phone: result.user_phone,
        status: result.status, total_num: result.total_num, product_type: result.product_type, write_off: result.write_off,
        write_times: result.write_times, write_day: result.write_day, cart_count: result.cart_count,
        writeoff_count: result.writeoff_count, image: cart_info[0].cart_info.productInfo.image, cart_info,
      };
    });
  }
}
