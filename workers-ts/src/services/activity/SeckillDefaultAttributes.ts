import { and, asc, eq } from 'drizzle-orm';
import type { DB } from '@/dao/BaseDao';
import { storeProductAttr, storeProductAttrValue } from '@/models/schema/product_relations';
import { ValidateException } from '@/utils/errors';

/** Internal data only, including cost and commission. The caller must establish
 * authorized activity/base identity and use an existing read-only RR snapshot.
 * This does not establish public exposure, thumbnail, VIP or PHP wire behavior. */
export async function readSeckillDefaultAttributeSources(db: DB, options: {
  activityId: number; baseProductId: number; maxRows: number;
}) {
  const { activityId, baseProductId, maxRows } = options;
  if (![activityId, baseProductId].every(id => Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647) ||
      !Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows >= 2_147_483_647) {
    throw new ValidateException('秒杀规格读取参数无效');
  }
  const attrs = (productId: number, type: number) => db.select({
    id: storeProductAttr.id, productId: storeProductAttr.productId,
    attrName: storeProductAttr.attrName, attrValues: storeProductAttr.attrValues, type: storeProductAttr.type,
  }).from(storeProductAttr).where(and(eq(storeProductAttr.productId, productId), eq(storeProductAttr.type, type)))
    // Keep the database's returned dimension order: PHP supplies no ORDER BY.
    .limit(maxRows + 1);
  const values = (productId: number, type: number) => db.select({
    id: storeProductAttrValue.id, productId: storeProductAttrValue.productId,
    productType: storeProductAttrValue.productType, suk: storeProductAttrValue.suk,
    stock: storeProductAttrValue.stock, sumStock: storeProductAttrValue.sumStock,
    sales: storeProductAttrValue.sales, price: storeProductAttrValue.price,
    settlePrice: storeProductAttrValue.settlePrice, integral: storeProductAttrValue.integral,
    image: storeProductAttrValue.image, unique: storeProductAttrValue.unique, cost: storeProductAttrValue.cost,
    barCode: storeProductAttrValue.barCode, otPrice: storeProductAttrValue.otPrice,
    vipPrice: storeProductAttrValue.vipPrice, weight: storeProductAttrValue.weight,
    volume: storeProductAttrValue.volume, brokerage: storeProductAttrValue.brokerage,
    brokerageTwo: storeProductAttrValue.brokerageTwo, type: storeProductAttrValue.type,
    quota: storeProductAttrValue.quota, quotaShow: storeProductAttrValue.quotaShow,
    code: storeProductAttrValue.code, diskInfo: storeProductAttrValue.diskInfo,
    writeTimes: storeProductAttrValue.writeTimes, writeValid: storeProductAttrValue.writeValid,
    writeDays: storeProductAttrValue.writeDays, writeStart: storeProductAttrValue.writeStart,
    writeEnd: storeProductAttrValue.writeEnd,
  }).from(storeProductAttrValue).where(and(eq(storeProductAttrValue.productId, productId),
    eq(storeProductAttrValue.type, type))).orderBy(asc(storeProductAttrValue.id)).limit(maxRows + 1);
  const [activityAttrs, baseAttrs, activityValues, baseValues] = await Promise.all([
    attrs(activityId, 1), attrs(baseProductId, 0), values(activityId, 1), values(baseProductId, 0),
  ]);
  if ([activityAttrs, baseAttrs, activityValues, baseValues].some(rows => rows.length > maxRows)) {
    throw new ValidateException('商品属性或规格超过读取上限');
  }
  return { activityAttrs, baseAttrs, activityValues, baseValues };
}

export type SeckillDefaultAttributeSources = Awaited<ReturnType<typeof readSeckillDefaultAttributeSources>>;

/** Pure internal transformation; leaves full business rows unchanged. No VIP,
 * image processing or PHP array-key/wire serialization is represented here. */
export function projectSeckillDefaultAttributeSources(source: SeckillDefaultAttributeSources) {
  const attrs = source.activityAttrs.length ? source.activityAttrs : source.baseAttrs;
  const baseBySuk = new Map<string, (typeof source.baseValues)[number]>();
  for (const row of source.baseValues) {
    // PHP getColumn's duplicate base-key winner is not established.
    if (baseBySuk.has(row.suk)) throw new ValidateException('基础商品规格名称重复');
    baseBySuk.set(row.suk, row);
  }
  const participating: string[][] = [];
  const entries = new Map<string, (typeof source.activityValues)[number]>();
  for (const row of source.activityValues) {
    row.suk.split(',').forEach((value, index) => (participating[index] ??= []).push(value));
    entries.set(row.suk, row);
  }
  const dimensions = attrs.map((row, index) => {
    const raw = row.attrValues.split(',');
    const allowed = participating[index];
    if (source.activityValues.length && !allowed) throw new Error('秒杀规格缺少属性维度');
    const intersection = allowed ? raw.filter(value => allowed.includes(value)) : [];
    const values = intersection.length ? intersection : raw;
    return { source: row, attrValues: values, attrValue: values.map(attr => ({ attr, check: false })) };
  });
  const valueEntries = Array.from(entries, ([suk, row]) => {
    const base = baseBySuk.get(suk);
    return { suk, source: row, productStock: base?.stock ?? 0, productPrice: base?.price ?? 0 };
  });
  return { dimensions, valueEntries };
}
