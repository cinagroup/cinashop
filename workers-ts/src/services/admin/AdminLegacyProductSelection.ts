import { and, asc, desc, eq, inArray, notInArray, sql, type SQL } from 'drizzle-orm';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { legacyCategory, storeProduct, systemLog, userLabel } from '@/models/schema';
import { lockBargainSourceProductChange } from '@/services/activity/BargainSourceProductLifecycle';
import { applyMobileProductBatch, applyMobileProductShow, type MobileProductAudit } from '@/services/product/MobileProductManagementCore';
import { lockProductWrite } from '@/services/product/ProductAssociationService';
import { ValidateException } from '@/utils/errors';
import { acquireAdminAuthorityWriteBarrier, adminAuthorityWriteError, loadAdminAuthorityLiveActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline, authorizeAdminLegacyProductRead } from './AdminLegacyProductReadAuthority';
import { productCatalogSelection } from './AdminProductCatalogReadService';

type Input = Record<string, unknown>;
type Operation = 'show' | 'hide' | 'delivery';
const invalid = (message: string): never => { throw new ValidateException(message); };
function exact(body: Input, fields: string[]) {
  if (Object.keys(body).length !== fields.length || fields.some(key => !Object.hasOwn(body, key)))
    invalid('商品批量操作参数不完整或包含未知字段');
}
function id(value: unknown) {
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^[1-9]\d{0,9}$/u.test(String(value))
    || Number(value) > 2147483647) invalid('商品编号无效');
  return Number(value);
}
function selection(raw: unknown, all: boolean) {
  if (!Array.isArray(raw) || raw.length > 100 || (!all && !raw.length)) return invalid('请选择 1 到 100 个商品');
  const ids = raw.map(id);
  if (new Set(ids).size !== ids.length) invalid('商品编号重复');
  return ids.sort((a, b) => a - b);
}
function filters(value: unknown) {
  if (typeof value !== 'object' || Array.isArray(value) || value === null) return invalid('全选必须指定筛选条件');
  const where = value as Input;
  // The historical toolbar drops owner, brand and label filters. Do not
  // broaden a request when the caller cannot provide the complete scope.
  exact(where, ['cate_id', 'excel', 'store_name', 'type', 'store_id', 'supplier_id', 'brand_id', 'store_label_id']);
  for (const scope of [where.store_id, where.supplier_id]) {
    if (scope !== '' && scope !== 0 && scope !== '0') invalid('此操作只支持平台商品');
  }
  if (typeof where.store_name !== 'string' || /[\ud800-\udfff]/u.test(where.store_name)
    || (where.excel !== 0 && where.excel !== '0')
    || !['string', 'number'].includes(typeof where.type) || !/^[0-5]$/u.test(String(where.type)))
    return invalid('全选条件无效');
  const query = new URLSearchParams({ store_name: where.store_name, type: String(where.type), excel: '0' });
  for (const key of ['brand_id', 'store_label_id']) {
    const values = where[key];
    if (!Array.isArray(values) || values.length > 100) return invalid('品牌或标签筛选无效');
    for (const entry of values) query.append(key + '[]', String(id(entry)));
  }
  const category = where.cate_id;
  if (Array.isArray(category)) {
    if (category.length > 100) invalid('分类超出范围');
    for (const entry of category) query.append('cate_id[]', String(id(entry)));
  } else if (category !== '' && category !== 0 && category !== '0') query.set('cate_id', String(id(category)));
  return productCatalogSelection(query);
}

export function productSelection(operation: Operation, body: Input) {
  if (body.all !== 0 && body.all !== '0' && body.all !== 1 && body.all !== '1') return invalid('请明确选择商品范围');
  const all = body.all === 1 || body.all === '1';
  exact(body, ['all', 'ids', ...(all ? ['where'] : []), ...(operation === 'delivery' ? ['delivery_type'] : [])]);
  const ids = selection(body.ids, all);
  // In the product list the checked-all counter is total minus unchecked IDs.
  const where = all ? filters(body.where) : [inArray(storeProduct.id, ids)];
  if (all && ids.length) where.push(notInArray(storeProduct.id, ids));
  const deliveryTypes: number[] = [];
  if (operation === 'delivery') {
    if (!Array.isArray(body.delivery_type) || !body.delivery_type.length || body.delivery_type.length > 2)
      return invalid('请选择配送方式');
    for (const raw of body.delivery_type) {
      if (![1, 2, '1', '2'].includes(raw) || deliveryTypes.includes(Number(raw))) invalid('配送方式无效或重复');
      deliveryTypes.push(Number(raw));
    }
  }
  return { operation, where, expected: all ? null : ids.length, deliveryTypes };
}

type Selection = ReturnType<typeof productSelection>;

async function targets(tx: DbClient, where: SQL[]) {
  const rows = await tx.select({ id: storeProduct.id }).from(storeProduct).where(and(
    eq(storeProduct.pid, 0), eq(storeProduct.type, 0), eq(storeProduct.relationId, 0),
    eq(storeProduct.isDel, 0), ...where,
  )).orderBy(asc(storeProduct.id)).limit(101);
  if (!rows.length || rows.length > 100) invalid('匹配的有效平台商品必须为 1 到 100 个');
  return rows.map(row => row.id);
}

export async function changeSelection(container: Container, actor: AdminAuthorityActor, input: Selection,
  audit: { path: string; name: string; ip: string }) {
  return withTx(container, async tx => {
    await acquireAdminAuthorityWriteBarrier(tx);
    await loadAdminAuthorityLiveActor(tx, actor, 'product.manage');
    const ids = await targets(tx, input.where);
    if (input.expected !== null && ids.length !== input.expected) invalid('选中商品不存在、已删除或不属于平台');
    if (input.operation !== 'delivery') for (const product of ids) await lockBargainSourceProductChange(tx, product);
    for (const product of ids) await lockProductWrite(tx, product);
    await tx.select({ id: storeProduct.id }).from(storeProduct).where(inArray(storeProduct.id, ids))
      .orderBy(asc(storeProduct.id)).for('update', { noWait: true });
    if ((await targets(tx, input.where)).join(',') !== ids.join(',')) invalid('商品范围已变化，请刷新后重试');
    const log: MobileProductAudit = async (db, event) => {
      await db.insert(systemLog).values(event.productIds.map(productId => ({
        adminId: actor.id, adminName: audit.name.slice(0, 64), ip: audit.ip.slice(0, 45),
        path: audit.path, page: '/product', method: 'PUT', type: 'product', addTime: event.now,
        action: 'product.batch_' + event.operation + ';id=' + productId
          + (event.operation === 'delivery' ? ';delivery=' + event.evidenceValues.join(',') : ''),
      })));
    };
    const result = input.operation === 'delivery'
      ? await applyMobileProductBatch(tx, { type: 3, ids, deliveryTypes: input.deliveryTypes }, log)
      : await applyMobileProductShow(tx, { ids, isShow: input.operation === 'show' ? 1 : 0 }, log);
    await loadAdminAuthorityLiveActor(tx, actor, 'product.manage');
    return result;
  }).catch(adminAuthorityWriteError);
}

export function productUserLabelTree(container: Container, actor: AdminAuthorityActor) {
  return withTx(container, async tx => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
    await authorizeAdminLegacyProductRead(tx, actor);
    const groups = await tx.select({ id: legacyCategory.id, name: legacyCategory.name }).from(legacyCategory)
      .where(and(eq(legacyCategory.ownerId, 0), eq(legacyCategory.group, 0), eq(legacyCategory.type, 0),
        eq(legacyCategory.relationId, 0), eq(legacyCategory.isShow, 1)))
      .orderBy(desc(legacyCategory.sort), asc(legacyCategory.id)).limit(5001);
    const labels = await tx.select({ id: userLabel.id, name: userLabel.name, label_cate: userLabel.labelCate }).from(userLabel)
      .where(and(eq(userLabel.type, 0), eq(userLabel.relationId, 0), eq(userLabel.status, 1)))
      .orderBy(desc(userLabel.sort), asc(userLabel.id)).limit(10001);
    if (groups.length > 5000 || labels.length > 10000) invalid('用户标签数据超出完整选择容量');
    const children = new Map<number, typeof labels>();
    for (const label of labels) {
      const bucket = children.get(label.label_cate) ?? [];
      bucket.push(label);
      children.set(label.label_cate, bucket);
    }
    if (children.has(0)) groups.push({ id: 0, name: '未分类' });
    const result = groups.map(group => ({ ...group, children: (children.get(group.id) ?? [])
      .map(label => ({ ...label, label_name: label.name, label: label.name, value: label.id })) }));
    if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 4 * 1024 * 1024) invalid('用户标签响应过长');
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return result;
  });
}
