import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeProduct, systemSupplier } from '@/models/schema';
import { storeBrand, storeProductLabel } from '@/models/schema/product_relations';
import { ValidateException } from '@/utils/errors';
import { publicProductPictures } from './ProductAssetPolicy';
import { seckillCatalogReferences, seckillDisplayLabel } from './SeckillDefaultProduct';

interface ListActivity {
  id: number;
  productId: number;
  type: number;
  relationId: number;
  storeLabelId: string | null;
}
type Owner = { type: number; relationId: number };
interface ListMetadata {
  brand_name: string;
  store_label_id: string[];
  store_label: Array<{ id: number; label_name: string; style_type: number; color: string;
    bg_color: string; border_color: string; icon: string }>;
}
const ids = (values: number[]) => [...new Set(values)];

/** The current list admits the existing PHP base deletion guard before
 * pagination. Enrichment must not read another relation's supplier label.
 * Platform and the synthetic legacy type-1 platform scope both use relation 0. */
function sameScope(activity: Owner, product: Owner): boolean {
  if (activity.relationId === 0 && product.relationId === 0 &&
      [0, 1].includes(activity.type) && [0, 1].includes(product.type)) return true;
  return [1, 2].includes(activity.type) && activity.type === product.type &&
    activity.relationId > 0 && activity.relationId === product.relationId;
}

/** Read page metadata on the caller's same repeatable-read snapshot. Base
 * visibility and purchase eligibility remain separate from the list predicate.
 * Only active public product brands and explicitly referenced visible labels
 * are projected. No activity ID substitutes for the base product ID. */
export async function readSeckillListMetadata(tx: DbClient, activities: readonly ListActivity[]): Promise<ListMetadata[]> {
  if (!activities.length) return [];
  if (activities.length > 50) throw new ValidateException('秒杀列表超过完整读取容量');
  const base = await tx.select({
    id: storeProduct.id, type: storeProduct.type, relationId: storeProduct.relationId, brandId: storeProduct.brandId,
  }).from(storeProduct).where(and(inArray(storeProduct.id, ids(activities.map(item => item.productId))), eq(storeProduct.isDel, 0)));
  const products = new Map(base.map(item => [item.id, item]));
  const rows = activities.map(activity => {
    const product = products.get(activity.productId);
    const visible = product && sameScope(activity, product);
    return { activity, product: visible ? product : null, references: seckillCatalogReferences(activity.storeLabelId) };
  });
  const brandIds = ids(rows.map(row => row.product?.brandId ?? 0).filter(id => id > 0));
  const labels = ids(rows.flatMap(row => row.product ? row.references.ids : []));
  const supplierIds = ids(rows.filter(row => row.product?.type === 2 && row.references.ids.length > 0)
    .map(row => row.product!.relationId));
  const [brands, labelRows, suppliers] = await Promise.all([
    brandIds.length ? tx.select({ id: storeBrand.id, name: storeBrand.brandName }).from(storeBrand)
      .where(and(inArray(storeBrand.id, brandIds), eq(storeBrand.isShow, 1), eq(storeBrand.isDel, 0))) : [],
    labels.length ? tx.select({
      id: storeProductLabel.id, label_name: storeProductLabel.labelName, style_type: storeProductLabel.styleType,
      color: storeProductLabel.color, bg_color: storeProductLabel.bgColor, border_color: storeProductLabel.borderColor,
      icon: storeProductLabel.icon, ownerType: storeProductLabel.type, ownerId: storeProductLabel.relationId,
    }).from(storeProductLabel).where(and(inArray(storeProductLabel.id, labels),
      eq(storeProductLabel.status, 1), eq(storeProductLabel.isShow, 1)))
      .orderBy(desc(storeProductLabel.sort), asc(storeProductLabel.id)) : [],
    supplierIds.length ? tx.select({ id: systemSupplier.id }).from(systemSupplier)
      .where(and(inArray(systemSupplier.id, supplierIds), eq(systemSupplier.isShow, 1), eq(systemSupplier.isDel, 0))) : [],
  ]);
  const brandNames = new Map(brands.map(brand => [brand.id, brand.name]));
  const activeSuppliers = new Set(suppliers.map(supplier => supplier.id));
  const accepted = rows.map(({ product, references }) => {
    const referencesSet = new Set(references.ids);
    const matching = product ? labelRows.filter(label => referencesSet.has(label.id) &&
      (label.ownerType === 0 && label.ownerId === 0 ||
       label.ownerType === 2 && product.type === 2 && label.ownerId === product.relationId &&
       activeSuppliers.has(product.relationId))) : [];
    return { brand_name: product ? brandNames.get(product.brandId) ?? '' : '', store_label_id: references.display, matching };
  });

  // A label can occur on many rows; resolve media once per admitted reference.
  // Existing asset policy bounds request batches to 10,000. No provider/R2 I/O.
  const unique = [...new Map(accepted.flatMap(row => row.matching.map(label => [label.id, label] as const))).values()];
  const icons = new Map<number, string>();
  for (let offset = 0; offset < unique.length; offset += 10_000) {
    const batch = unique.slice(offset, offset + 10_000);
    const resolved = await publicProductPictures(tx, batch.map(label =>
      ({ image: label.icon, type: label.ownerType, relationId: label.ownerId })));
    for (let index = 0; index < batch.length; index++) icons.set(batch[index].id, resolved[index]);
  }
  return accepted.map(({ brand_name, store_label_id, matching }) => ({
    brand_name, store_label_id, store_label: matching.map(label => seckillDisplayLabel(label, icons.get(label.id) ?? '')),
  }));
}

/** PHP bcdiv(...,4) followed by bcmul(...,10,1) truncates rather than
 * rounding at the final decimal. Monetary columns are exact PG numeric(12,2)
 * strings, so compute the equivalent signed truncation on integer cents. */
export function seckillListDiscount(price: string, oldPrice: string): number {
  const cents = (value: string): bigint => {
    if (!/^-?\d{1,10}\.\d{2}$/.test(value)) throw new ValidateException('秒杀展示价格无效');
    return BigInt(value.replace('.', ''));
  };
  const divisor = cents(oldPrice);
  const amount = cents(price);
  return divisor === 0n ? 10 : Number(amount * 100n / divisor) / 10;
}
