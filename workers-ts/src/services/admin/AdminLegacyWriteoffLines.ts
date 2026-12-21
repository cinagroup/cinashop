import { eq, sql } from 'drizzle-orm';
import { createContainerFromDb, type DbClient } from '@/lib/di';
import { storeOrderCartInfo as cart, storeOrderWriteoff as record } from '@/models/schema';
import { calculateWriteoffLinePrice, StoreOrderWriteoffService } from '@/services/order/StoreOrderWriteoffService';
import { parseSupplierSnapshot, supplierSnapshotObject } from '@/services/supplier/SupplierReadSupport';

// Resolve settlement settings on this transaction without publishing uncommitted values to KV.
export function writeoff(db: DbClient) {
  return new StoreOrderWriteoffService(createContainerFromDb(db), {
    CONFIG_KV: { async get() { return null; }, async put() {}, async delete() {} },
  });
}

export async function writeoffLines(db: DbClient, row: {
  id: number; uid: number; total: number; status: number; store: number; supplier: number; kind: number; parent: number;
}, lock: boolean, missing: () => Error, conflict: () => Error) {
  const id = row.id;
  const lines = db.select({ id: cart.id, cartId: cart.cartId, uid: cart.uid, oid: cart.oid, product: cart.productId, kind: cart.productType,
    owner: cart.type, store: cart.relationId, count: cart.cartNum, remaining: cart.writeSurplusTimes, limit: cart.writeTimes,
    start: cart.writeStart, end: cart.writeEnd, used: cart.isWriteoff, refund: cart.refundNum,
    revision: sql<string>`xmin::text`, raw: sql<string | null>`CASE WHEN octet_length(${cart.cartInfo}) <= 65536 THEN ${cart.cartInfo} END`,
  }).from(cart).where(eq(cart.oid, id)).orderBy(cart.id).limit(201);
  const list = await (lock ? lines.for('update', { noWait: true }) : lines);
  if (!list.length || list.length > 200 || list.reduce((n, line) => n + line.count, 0) !== row.total) throw missing();
  const history = await db.select({
    line: record.orderCartId, product: record.productId, kind: record.productType, owner: record.type,
    relation: record.relationId, quantity: sql<number>`sum(${record.writeoffNum})::bigint`,
    valid: sql<boolean>`bool_and(${record.uid}=${row.uid} AND ${record.writeoffNum}>0)`,
  }).from(record).where(eq(record.oid, id)).groupBy(record.orderCartId, record.productId, record.productType, record.type, record.relationId).limit(201);
  const byLine = new Map(history.map(entry => [entry.line, entry]));
  if (history.length > list.length || byLine.size !== history.length) throw conflict();
  const items = list.map(line => {
    const used = byLine.get(line.id);
    if ((used && (!used.valid || used.product !== line.product || used.kind !== line.kind
      || used.owner !== line.owner || used.relation !== line.store)) || Number(used?.quantity ?? 0) !== line.limit - line.remaining)
      throw conflict();
    byLine.delete(line.id);
    const owned = row.supplier > 0 ? line.owner === 2 && line.store === row.supplier
      : (line.owner === 0 && line.store === 0) || (row.store > 0 && line.owner === 1 && line.store === row.store);
    if (!owned || line.uid !== row.uid || ![0, 4].includes(line.kind) || (row.kind === 4 && line.kind !== 4) || line.count < 1 ||
      line.product < 1 || line.refund || line.limit < 1 || line.remaining < 0 || line.remaining > line.limit ||
      line.used !== Number(!line.remaining) || !line.raw) throw missing();
    const snapshot = parseSupplierSnapshot(line.raw, 65536);
    if (!snapshot) throw missing();
    const products = ['productInfo', 'product', 'product_info'].filter(key => Object.hasOwn(snapshot, key)).map(key => {
      const product = supplierSnapshotObject(snapshot[key]);
      if (!product) throw missing();
      return product;
    });
    if (!products.length) throw missing();
    try { calculateWriteoffLinePrice(line.raw, line.limit); } catch { throw missing(); }
    const check = (value: unknown, expected: number) => {
      if (value !== undefined && value !== expected && value !== String(expected)) throw missing();
    };
    check(snapshot.uid, row.uid);
    if (!row.parent || (snapshot.oid !== row.parent && snapshot.oid !== String(row.parent))) check(snapshot.oid, id);
    for (const product of products) check(product.id, line.product);
    for (const part of [snapshot, ...products]) {
      check(part.relation_id, line.store);
      check(part.relationId, line.store);
      check(part.product_id, line.product);
      check(part.productId, line.product);
      check(part.supplierId, row.supplier);
      check(part.storeId, row.store);
      check(part.productType, line.kind);
      check(part.supplier_id, row.supplier);
      check(part.store_id, row.store);
      check(part.product_type, line.kind);
    }
    const title = products[0].store_name ?? products[0].storeName;
    if (typeof title !== 'string' || !title.trim() || title.length > 256 || /[<>\p{Cc}]/u.test(title)) throw missing();
    return { ...line, title };
  });
  if (byLine.size || (row.status === 0 && history.length) || (row.status === 5 && !history.length)
    || (row.status === 2 && items.some(item => item.remaining))) throw conflict();
  return items;
}
