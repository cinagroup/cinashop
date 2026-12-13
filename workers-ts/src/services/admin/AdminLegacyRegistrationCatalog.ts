import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeNewcomer as campaign, storeProduct as goods, storeProductAttrValue as sku } from '@/models/schema';
import type { NormalizedRegisterConfig } from '@/services/activity/AdminNewcomerService';
import { canonicalNewcomerBaseSkuUnique } from '@/services/activity/NewcomerSkuIdentity';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { levelActivationHash } from './AdminLevelActivationInput';

const invalid = () => new ValidateException('请提供完整的新人商品、规格、价格与目录版本');
const inconsistent = () => new ServiceUnavailableException('新人商品归属或规格不完整，请先核对目录');
const platform = (row: { type: number; productType: number; relationId: number; pid?: number; merId?: number }) =>
  row.type === 0 && row.productType === 0 && row.relationId === 0 && !row.pid && !row.merId;

function pair(value: unknown, first: string, second: string): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 2
    && Object.hasOwn(value, first) && Object.hasOwn(value, second);
}

/** Only explicit, versioned submissions replace the catalog. An omitted list
 * must not be interpreted as an instruction to remove every campaign. */
export function catalogIntent(body: Record<string, unknown>) {
  if (!Object.hasOwn(body, 'product') && !Object.hasOwn(body, 'catalog_revision')) return null;
  if (typeof body.catalog_revision !== 'string' || !/^[a-f0-9]{64}$/u.test(body.catalog_revision)
    || !Array.isArray(body.product) || body.product.length > 100) throw invalid();
  for (const row of body.product) {
    if (!pair(row, 'product_id', 'attr') || !Number.isInteger(row.product_id) || !Array.isArray(row.attr)) throw invalid();
    for (const attr of row.attr) {
      if (!pair(attr, 'unique', 'price') || typeof attr.price !== 'string' || typeof attr.unique !== 'string'
        || !/^[a-zA-Z0-9_-]{1,8}$/u.test(attr.unique)) throw invalid();
    }
  }
  return body.catalog_revision;
}

type Products = NormalizedRegisterConfig['products'];
export async function lockRegistrationGoods(tx: DbClient, products: Products) {
  await tx.execute(sql`LOCK TABLE ${campaign} IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
  if (!products.length) return;
  const rows = await tx.select({ id: goods.id, pid: goods.pid, merId: goods.merId, type: goods.type, productType: goods.productType, relationId: goods.relationId })
    .from(goods).where(inArray(goods.id, products.map(row => row.productId))).orderBy(goods.id).for('update', { noWait: true });
  if (rows.length !== products.length || !rows.every(platform)) throw invalid();
}

export async function registrationCatalog(tx: DbClient) {
  const active = await tx.select({ id: campaign.id, product: campaign.productId, type: campaign.type,
    productType: campaign.productType, relationId: campaign.relationId, price: campaign.price, sales: campaign.sales,
    version: sql<string>`xmin::text` }).from(campaign).where(eq(campaign.isDel, 0)).orderBy(campaign.productId, campaign.id).limit(101);
  const ids = active.map(row => row.product);
  if (active.length > 100 || new Set(ids).size !== ids.length || !active.every(platform)) throw inconsistent();
  const products = ids.length ? await tx.select({ id: goods.id, pid: goods.pid, merId: goods.merId, type: goods.type, productType: goods.productType, relationId: goods.relationId,
    name: goods.storeName, version: sql<string>`xmin::text` }).from(goods).where(inArray(goods.id, ids)).orderBy(goods.id) : [];
  if (products.length !== ids.length || !products.every(platform)) throw inconsistent();
  const index = new Map(products.map(row => [row.id, row.name]));
  const columns = { id: sku.id, owner: sku.productId, unique: sku.unique, suk: sku.suk, productType: sku.productType,
    price: sku.price, retired: sku.isRetired, version: sql<string>`xmin::text` };
  const bases = ids.length ? await tx.select(columns).from(sku).where(and(eq(sku.type, 0), eq(sku.isRetired, 0),
    inArray(sku.productId, ids))).orderBy(sku.id).limit(20001) : [];
  const offers = ids.length ? await tx.select(columns).from(sku).where(and(eq(sku.type, 7),
    inArray(sku.productId, active.map(row => row.id)))).orderBy(sku.id).limit(20001) : [];
  // The shared writer rebuilds type 7 rows. Never erase an archived identity
  // or silently omit a conflicting historical SKU during a round trip.
  if (bases.length > 20000 || offers.length > 20000) throw inconsistent();
  const product = active.map(item => {
    const bySuk = new Map<string, string>(), used = new Set<string>();
    for (const base of bases.filter(row => row.owner === item.product)) {
      const unique = canonicalNewcomerBaseSkuUnique(base.unique);
      if (base.productType !== 0 || !unique || used.has(unique) || bySuk.has(base.suk)) throw inconsistent();
      bySuk.set(base.suk, unique); used.add(unique);
    }
    const attr = offers.filter(row => row.owner === item.id).map(row => {
      const unique = bySuk.get(row.suk);
      if (!unique || row.productType !== 0 || row.retired !== 0 || !row.unique.trim()) throw inconsistent();
      return { unique, activity_unique: row.unique, price: row.price, suk: row.suk };
    });
    if (!attr.length || attr.length > 200 || new Set(attr.map(row => row.unique)).size !== attr.length
      || new Set(attr.map(row => row.activity_unique)).size !== attr.length) throw inconsistent();
    return { id: item.id, product_id: item.product, store_name: index.get(item.product), price: item.price, attr };
  });
  const catalog_revision = await levelActivationHash({ domain: 'legacy-registration-catalog-v1', active, products, bases, offers });
  return { product, catalog_revision };
}

export function verifyRegistrationCatalog(view: Awaited<ReturnType<typeof registrationCatalog>>, expected: Products) {
  if (view.product.length !== expected.length) throw inconsistent();
  for (const [i, product] of expected.entries()) {
    const actual = view.product[i];
    const prices = new Map(actual.attr.map(row => [row.unique, row.price]));
    if (actual.product_id !== product.productId || prices.size !== product.skus.length
      || product.skus.some(row => prices.get(row.unique) !== row.price)
      || actual.price !== Math.min(...product.skus.map(row => Number(row.price))).toFixed(2)) throw inconsistent();
  }
}
