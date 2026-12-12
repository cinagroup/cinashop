import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeBargain, storeCombination, storeIntegral, storeProduct, storeProductAttr as dimension,
  storeProductAttrValue as sku, storeSeckill } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const activities = [storeSeckill, storeBargain, storeCombination, storeIntegral] as const;
const MAX_SKUS = 500;
const conflict = () => new HttpApiException('商品规格或对应基础规格无法唯一核对', 409, 409);
const capacity = () => new ServiceUnavailableException('商品规格超过完整读取容量');

async function subject(db: DbClient, id: number, type: number) {
  const columns = { id: storeProduct.id, productType: storeProduct.productType, specType: storeProduct.specType };
  const platform = and(eq(storeProduct.type, 0), eq(storeProduct.relationId, 0), eq(storeProduct.pid, 0), eq(storeProduct.isDel, 0));
  if (type === 0) {
    return (await db.select(columns).from(storeProduct).where(and(platform, eq(storeProduct.id, id))).limit(1))[0];
  }
  // The typed ID is an activity product row, including the child (not the
  // parent campaign) for seckill. Never fall back to a same-ID ordinary item.
  const table = activities[type - 1]!;
  return (await db.select(columns).from(table).innerJoin(storeProduct, eq(storeProduct.id, table.productId))
    .where(and(platform, eq(table.id, id), eq(table.type, 0), eq(table.relationId, 0), eq(table.isDel, 0),
      eq(table.productType, storeProduct.productType), type === 3 ? eq(storeCombination.merId, 0) : undefined)).limit(1))[0];
}

const text = (value: string) => value.length > 0 && value === value.trim() && !/[\p{Cc}]/u.test(value);
function dimensions(rows: { name: string; values: string }[], specType: number) {
  if (rows.length > 10 || rows.some(row => row.values.length > 20000)) throw capacity();
  if (specType !== 0 && specType !== 1) throw conflict();
  if (specType === 0 && !rows.length) return [{ value: '规格', detail: ['默认'] }];
  if (!rows.length || new Set(rows.map(row => row.name)).size !== rows.length) throw conflict();
  return rows.map(({ name, values }) => {
    const detail = values.split(',');
    if (detail.length > 100) throw capacity();
    if (!text(name) || ['__proto__', 'constructor', 'prototype'].includes(name) || detail.some(part => !text(part))
      || new Set(detail).size !== detail.length) throw conflict();
    return { value: name, detail };
  });
}

export function readProductAttributes(container: Container, actor: AdminAuthorityActor, id: number, type: number) {
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647 || !Number.isInteger(type) || type < 0 || type > activities.length)
    throw new ValidateException('商品规格编号或类型无效');
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'product.manage');
    const permission = type === 3 ? 'combination.view' : 'activity.view';
    if (live.divisionId !== 0 || (type !== 0 && live.level !== 0 && !hasAdminPermission(live.keys, permission)))
      throw new AuthException('无权查看此商品规格', ApiErrorCode.ERR_AUTH);
    const product = await subject(db, id, type);
    if (!product) throw new NotFoundException('商品或活动不存在');

    // Price, quota, stock and identity come from live rows. Display snapshots
    // can contain stale base uniques, unfiltered credentials and retired rows.
    const rows = await db.select({ id: sku.id, unique: sku.unique, suk: sku.suk, price: sku.price,
      stock: sku.stock, quota: sku.quota, integral: sku.integral, productType: sku.productType }).from(sku)
      .where(and(eq(sku.productId, id), eq(sku.type, type), eq(sku.isRetired, 0)))
      .orderBy(asc(sku.id)).limit(MAX_SKUS + 1);
    if (rows.length > MAX_SKUS) throw capacity();
    if (!rows.length) throw new NotFoundException('没有现役商品规格');
    const attr = dimensions(await db.select({ name: dimension.attrName, values: sql<string>`left(${dimension.attrValues},20001)` })
      .from(dimension).where(and(eq(dimension.productId, id), eq(dimension.type, type)))
      .orderBy(asc(dimension.id)).limit(11), product.specType);
    if (new Set(rows.map(row => row.suk)).size !== rows.length
      || new Set(rows.map(row => row.unique.trimEnd())).size !== rows.length
      || (type === 0 && attr.reduce((size, dim) => size * dim.detail.length, 1) !== rows.length)
      || (product.specType === 0 && (rows.length !== 1 || rows[0].suk !== '默认'))) throw conflict();

    // Activities may select a subset of dimensions. They must still resolve to
    // exactly one active source SKU each. Never synthesize a Cartesian product.
    if (type !== 0) {
      const bases = await db.select({ suk: sku.suk, productType: sku.productType }).from(sku)
        .where(and(eq(sku.productId, product.id), eq(sku.type, 0), eq(sku.isRetired, 0),
          inArray(sku.suk, rows.map(row => row.suk)))).limit(rows.length + 1);
      if (bases.length !== rows.length || new Set(bases.map(base => base.suk)).size !== rows.length
        || bases.some(base => base.productType !== product.productType)) throw conflict();
    }
    const value = rows.map(row => {
      const parts = row.suk.split(','), unique = row.unique.replace(/ +$/u, '');
      if (row.id <= 0 || row.productType !== product.productType || !unique || unique.length > 8 || /[\s\p{Cc}]/u.test(unique)
        || parts.length !== attr.length || parts.some((part, index) => !attr[index].detail.includes(part))
        || !/^\d{1,10}(?:\.\d{1,2})?$/u.test(row.price) || row.stock < 0 || (type !== 0 && row.quota < 0)
        || (type === 4 && row.integral < 0)) throw conflict();
      return { id: row.id, unique, suk: row.suk, detail: Object.fromEntries(attr.map((dim, index) => [dim.value, parts[index]])),
        price: row.price, stock: row.stock, ...(type === 0 ? {} : { quota: row.quota }), ...(type === 4 ? { integral: row.integral } : {}) };
    });
    const info = { attr, value };
    if (new TextEncoder().encode(JSON.stringify(info)).byteLength > 1024 * 1024) throw capacity();
    await assertAdminLegacyProductReadDeadline(db, actor);
    return info;
  }).catch(adminAuthorityWriteError);
}
