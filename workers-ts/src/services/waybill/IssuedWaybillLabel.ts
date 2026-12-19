import { and, eq, gt, gte, inArray, or, sql } from 'drizzle-orm';
import { isUserCenterPublicImage } from '../../../../view/common/userCenterDesign';
import type { DbClient } from '@/lib/di';
import { orderWaybillJob as job, storeOrder as order, storeOrderCartInfo as line, storeOrderStatus as status } from '@/models/schema';
import { legacyOrderParentMatches } from '@/services/admin/AdminLegacyOrderReadSupport';
import { validateMerchantTracking } from '@/services/admin/AdminLegacyOrderTrackingService';
import { excludeDelegatedOrders } from '@/services/admin/AdminSelfOperatedOrderScope';
import { supplierParcelScope } from '@/services/admin/AdminSupplierTrackingScope';
import { boundedOrderCartRows, parseSupplierSnapshot, supplierSnapshotObject } from '@/services/supplier/SupplierReadSupport';
import { NotFoundException, ValidateException } from '@/utils/errors';

const missing = () => new NotFoundException('未找到可打印的已签发电子面单');
export const validWaybillReference = (raw: string) =>
  /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/u.test(raw) && !/^0[0-9]*$/u.test(raw);
export function labelReference(request: Request, path: string, raw: string | undefined) {
  if (!raw || !validWaybillReference(raw) || new URL(request.url).pathname !== path + raw || /[?#]/u.test(request.url)
    || !['GET', 'HEAD'].includes(request.method) || request.body !== null || (request.headers.get('content-length') ?? '0') !== '0'
    || ['transfer-encoding','x-tenant-id','x-store-id','x-supplier-id','x-merchant-id'].some(key => request.headers.has(key)))
    throw new ValidateException('仅接受发货订单主键或订单号');
  return raw;
}

function printable(value: string) {
  if (!isUserCenterPublicImage(value) || !value.startsWith('https://') || value.includes('#')) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password && !url.port && url.pathname !== '/'
      && /^[a-z0-9.-]+\.[a-z]{2,}$/u.test(url.hostname) && !/\.(?:local|localhost|internal)$/u.test(url.hostname);
  } catch { return false; }
}

type Parcel = { id: number; uid: number; total: number; supplierId: number; pid: number };

type Issuance = { id: number; source: number; root: number; request: string; mode: string; selection: string };

// SupplierFulfillmentService records this result in the same transaction as
// delivery. A request selecting every cart can deliver in place, so the
// receipt's split flag describes the outcome, not the requested mode.
async function verifyReceipt(db: DbClient, id: number, issued: Issuance) {
  if (!/^[a-f0-9]{64}$/u.test(issued.request)) throw missing();
  const prefix = `{"v":1,"account":${issued.id},`;
  const rows = await db.select({ message: status.changeMessage }).from(status)
    .where(and(eq(status.oid, issued.root), eq(status.changeType, 'waybill_delivery'),
      sql`${status.changeMessage} LIKE ${prefix + '%'}`)).limit(2);
  if (rows.length !== 1) throw missing();
  const message = rows[0].message;
  let remaining: unknown;
  try { remaining = JSON.parse(message).remaining_order_id; } catch { throw missing(); }
  const split = id !== issued.source;
  if (split ? typeof remaining !== 'number' || !Number.isInteger(remaining) || remaining <= 0 || remaining > 2147483647
    || remaining === id || remaining === issued.root || (issued.source !== issued.root && remaining !== issued.source)
    : remaining !== null) throw missing();
  if (message !== JSON.stringify({ v: 1, account: issued.id, request: issued.request, split,
    order_id: id, remaining_order_id: remaining })) throw missing();
}

function selectedQuantities(issued: Issuance) {
  if (issued.mode === 'whole' && issued.selection === '[]') return null;
  if (issued.mode !== 'split') throw missing();
  let items: unknown;
  try { items = JSON.parse(issued.selection); } catch { throw missing(); }
  if (!Array.isArray(items) || !items.length || items.length > 200) throw missing();
  const selected = new Map<string, number>();
  for (const item of items) {
    const { cartId, cartNum } = item ?? {};
    if (typeof cartId !== 'string' || !cartId || cartId !== cartId.trim() || cartId.length > 50
      || selected.has(cartId) || !Number.isSafeInteger(cartNum) || cartNum < 1) throw missing();
    selected.set(cartId, cartNum);
  }
  if (JSON.stringify(Array.from(selected, ([cartId, cartNum]) => ({ cartId, cartNum }))) !== issued.selection) throw missing();
  return selected;
}

// An issued split creates new cart row IDs. cloneCart preserves the original
// snapshot and marks delivered rows with split_status=2. Never select siblings.
async function verifyLines(db: DbClient, parcel: Parcel, issued: Issuance) {
  const sourceId = issued.source, selected = selectedQuantities(issued);
  const rows = await boundedOrderCartRows(db, [parcel], 65536, 200);
  if (!rows.length || rows.reduce((n, r) => n + r.cartNum, 0) !== parcel.total) throw missing();
  if (selected) {
    if (selected.size !== rows.length) throw missing();
    if (sourceId === parcel.id) {
      if (rows.some(row => selected.get(row.cartId) !== row.cartNum)) throw missing();
    } else if (sourceId === issued.root) {
      const origins = await db.select({ original: line.oldCartId, quantity: line.cartNum }).from(line)
        .where(eq(line.oid, parcel.id)).limit(201);
      for (const row of origins) {
        if (selected.get(row.original) !== row.quantity) throw missing();
        selected.delete(row.original);
      }
      if (selected.size) throw missing();
    } else {
      // On a later split cloneCart retains the original root cart ID, not
      // the intermediate ID. The receipt binds the remaining source above.
      const quantities = [...selected.values()].sort((a, b) => a - b);
      const delivered = rows.map(row => row.cartNum).sort((a, b) => a - b);
      if (quantities.some((n, i) => delivered[i] !== n)) throw missing();
    }
  }
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.oversized || row.uid !== parcel.uid || row.oid !== parcel.id || row.relationId !== parcel.supplierId
      || row.type !== (parcel.supplierId ? 2 : 0) || row.productType !== 0 || row.productId < 1 || row.cartNum < 1
      || ![0,1].includes(row.isGift) || !row.cartId.trim() || row.cartId !== row.cartId.trim() || seen.has(row.cartId)
      || row.splitStatus !== (sourceId === parcel.id ? 0 : 2)) throw missing();
    seen.add(row.cartId);
    const data = parseSupplierSnapshot(row.cartInfo, 65536);
    if (!data) throw missing();
    const check = (value: unknown, ...ids: number[]) => {
      if (value !== undefined && !ids.some(id => value === id || value === String(id))) throw missing();
    };
    check(data.uid, parcel.uid);
    check(data.oid, parcel.id, sourceId, parcel.pid || parcel.id);
    check(data.product_id, row.productId);
    check(data.productId, row.productId);
    for (const key of ['', 'product', 'productInfo', 'product_info']) {
      if (key && !Object.hasOwn(data, key)) continue;
      const item = key ? supplierSnapshotObject(data[key]) : data;
      if (!item) throw missing();
      if (key) check(item.id, row.productId);
      for (const field of ['supplier_id','supplierId','relation_id','relationId']) check(item[field], parcel.supplierId);
      for (const field of ['store_id','storeId','staff_id','staffId','mer_id','merId','product_type','productType']) check(item[field], 0);
    }
  }
}

export type LabelScope = { type: 'self' } | { type: 'managed' } | { type: 'supplier'; supplierId: number };
export async function issuedWaybillLabel(db: DbClient, scope: LabelScope, reference: string, assignmentConfigured: boolean) {
  if (!validWaybillReference(reference)) throw new ValidateException('订单标识无效');
  const owner = scope.type === 'supplier' ? scope.supplierId : undefined;
  if (owner !== undefined && (!Number.isInteger(owner) || owner < 1 || owner > 2147483647)) throw missing();
  const numeric = /^[1-9][0-9]{0,9}$/u.test(reference) && Number(reference) <= 2147483647;
  const candidates = await db.select({ id: order.id }).from(order).where(and(
    or(eq(order.orderId, reference), numeric ? eq(order.id, Number(reference)) : undefined),
    scope.type === 'self' ? eq(order.supplierId, 0) : owner ? eq(order.supplierId, owner) : gt(order.supplierId, 0),
    eq(order.isDel, 0), eq(order.isSystemDel, 0))).limit(2);
  if (candidates.length !== 1) throw missing();
  const id = candidates[0].id;
  const [parcel] = await db.select({ id: order.id, pid: order.pid, orderId: order.orderId, uid: order.uid,
    total: order.totalNum, supplierId: order.supplierId, expressName: order.deliveryName, expressCode: order.deliveryCode,
    expressNo: order.deliveryId, label: order.kuaidiLabel,
    dump: sql<string | null>`case when octet_length(${order.expressDump})<=8192 then ${order.expressDump} end` })
    .from(order).where(and(scope.type === 'self'
      ? and(eq(order.id,id), eq(order.supplierId,0), legacyOrderParentMatches)
      : supplierParcelScope(id, owner),
      gt(order.uid,0), gte(order.pid,0), eq(order.storeId,0), eq(order.merId,0), eq(order.clerkId,0), eq(order.staffId,0),
      eq(order.divisionId,0), eq(order.divisionAgentId,0), eq(order.divisionStaffId,0), eq(order.productType,0),
      eq(order.paid,1), inArray(order.status,[1,2,3]), eq(order.isStockUp,1), eq(order.shippingType,1),
      eq(order.deliveryType,'express'), eq(order.deliveryUid,0), inArray(order.supplierAllocationStatus,[0,2]),
      sql`NOT EXISTS (SELECT 1 FROM ${order} child WHERE child.pid=${order.id})`,
      sql`NOT EXISTS (SELECT 1 FROM ${line} item WHERE item.oid=${order.id} AND (item.staff_id<>0 OR item.delivery_id<>0))`));
  if (!parcel || !parcel.dump || !printable(parcel.label)) throw missing();
  validateMerchantTracking(parcel, missing);
  const root = parcel.pid || id;
  const jobs = await db.select({ id: job.id, source: job.orderId, no: job.orderNo, root: job.rootOrderId, mode: job.fulfillmentMode,
    request: job.requestHash, selection: job.cartSelection,
    code: job.carrierCode, name: job.carrierName, number: job.trackingNumber, label: job.labelUrl, supplier: job.supplierId,
    store: job.storeId, actor: job.actorType, actorId: job.actorId, serviceId: job.actorServiceId, sent: job.sentTime,
    sender: job.senderName, phone: job.senderPhone, address: job.senderAddress, template: job.templateId })
    .from(job).where(and(eq(job.fulfilledOrderId,id),eq(job.status,'SENT'))).limit(2);
  const issued = jobs[0];
  if (jobs.length !== 1 || !issued || issued.id < 1 || issued.sent < 1 || issued.actorId < 1 || issued.serviceId !== 0
    || !(issued.actor === 'admin' || (issued.actor === 'supplier' && parcel.supplierId > 0))
    || issued.root !== root || issued.supplier !== parcel.supplierId || issued.store !== 0
    || !issued.code || issued.code !== parcel.expressCode || issued.name !== parcel.expressName
    || issued.number !== parcel.expressNo || issued.label !== parcel.label
    || (issued.source !== id && (!parcel.pid || issued.mode !== 'split'))
    || parcel.dump !== JSON.stringify({ com: issued.code, from_name: issued.sender, from_tel: issued.phone,
      from_addr: issued.address, temp_id: issued.template, waybill_job_id: issued.id })) throw missing();
  const ids = [...new Set([id,root,issued.source])];
  const related = await db.select({ id: order.id, pid: order.pid, no: order.orderId, supplier: order.supplierId })
    .from(order).where(and(inArray(order.id,ids), eq(order.uid,parcel.uid), eq(order.storeId,0), eq(order.merId,0),
      eq(order.staffId,0), eq(order.clerkId,0), eq(order.divisionId,0), eq(order.divisionAgentId,0), eq(order.divisionStaffId,0),
      eq(order.paid,1), eq(order.isDel,0), eq(order.isSystemDel,0), inArray(order.supplierAllocationStatus,[0,2])));
  const source = related.find(row => row.id === issued.source);
  if (related.length !== ids.length || !source || source.no !== issued.no || source.supplier !== parcel.supplierId
    || (source.id !== root && source.pid !== root)) throw missing();
  await excludeDelegatedOrders(db, ids, assignmentConfigured, missing);
  await verifyReceipt(db, id, issued);
  await verifyLines(db, parcel, issued);
  return { id: issued.id, order_id: id, fulfilled_order_id: id, label_url: issued.label };
}
