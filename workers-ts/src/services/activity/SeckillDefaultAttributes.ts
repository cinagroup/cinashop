import { and, asc, eq, sql } from 'drizzle-orm';
import type { DB } from '@/dao/BaseDao';
import { storeProductAttr, storeProductAttrValue } from '@/models/schema/product_relations';
import { ValidateException } from '@/utils/errors';

type Dimension = Pick<typeof storeProductAttr.$inferSelect, 'id' | 'productId' | 'attrName' | 'attrValues' | 'type'>;

const DETAIL_ROW_LIMIT = 500;
const MAX_DIMENSION_TEXT = 20_000;

async function readDimensions(db: DB, productId: number, type: number, maxRows: number): Promise<Dimension[]> {
  const rows = await db.select({
    id: storeProductAttr.id, productId: storeProductAttr.productId, attrName: storeProductAttr.attrName,
    attrValues: sql<string>`left(${storeProductAttr.attrValues},20001)`, type: storeProductAttr.type,
  }).from(storeProductAttr).where(and(eq(storeProductAttr.productId, productId), eq(storeProductAttr.type, type)))
    // The legacy reader uses the database's dimension order.
    .limit(maxRows + 1);
  if (rows.length > maxRows || rows.some(row => row.attrValues.length > MAX_DIMENSION_TEXT)) {
    throw new ValidateException('商品属性或规格超过读取上限');
  }
  return rows;
}

/** Only the resolved dimension list and participating SKU names contribute to productAttr. */
function projectDimensions(rows: readonly Dimension[], skus: readonly { suk: string }[]) {
  if (rows.reduce((size, row) => size + row.attrValues.length, 0) > 100_000) {
    throw new ValidateException('商品属性或规格超过读取上限');
  }
  const participating: Set<string>[] = [];
  for (const { suk } of skus) {
    suk.split(',').forEach((value, index) => (participating[index] ??= new Set()).add(value));
  }
  return rows.map((row, index) => {
    const raw = row.attrValues.split(',');
    const allowed = participating[index];
    if (skus.length && !allowed) throw new ValidateException('秒杀规格缺少属性维度');
    const intersection = allowed ? raw.filter(value => allowed.has(value)) : [];
    const values = intersection.length ? intersection : raw;
    return { source: row, attrValues: values, attrValue: values.map(attr => ({ attr, check: false })) };
  });
}

export function seckillPublicDimension({ source, attrValues, attrValue }: ReturnType<typeof projectDimensions>[number]) {
  return { id: source.id, product_id: source.productId, attr_name: source.attrName, attr_values: attrValues,
    type: source.type, attr_value: attrValue };
}

/** Both identities have already been authorized in the caller's current read snapshot. */
export async function readSeckillDefaultProductAttr(db: DB, activityId: number, baseProductId: number) {
  const activity = await readDimensions(db, activityId, 1, DETAIL_ROW_LIMIT);
  const dimensions = activity.length ? activity : await readDimensions(db, baseProductId, 0, DETAIL_ROW_LIMIT);
  if (!dimensions.length) return [];
  const skus = await db.select({ suk: storeProductAttrValue.suk }).from(storeProductAttrValue)
    .where(and(eq(storeProductAttrValue.productId, activityId), eq(storeProductAttrValue.type, 1)))
    .limit(DETAIL_ROW_LIMIT + 1);
  if (skus.length > DETAIL_ROW_LIMIT) throw new ValidateException('商品属性或规格超过读取上限');
  return projectDimensions(dimensions, skus).map(seckillPublicDimension);
}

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
    readDimensions(db, activityId, 1, maxRows), readDimensions(db, baseProductId, 0, maxRows), values(activityId, 1), values(baseProductId, 0),
  ]);
  if (activityValues.length > maxRows || baseValues.length > maxRows) {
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
  const dimensions = projectDimensions(attrs, source.activityValues);
  const entries = new Map(source.activityValues.map(row => [row.suk, row]));
  const valueEntries = Array.from(entries, ([suk, row]) => {
    const base = baseBySuk.get(suk);
    return { suk, source: row, productStock: base?.stock ?? 0, productPrice: base?.price ?? 0 };
  });
  return { dimensions, valueEntries };
}
