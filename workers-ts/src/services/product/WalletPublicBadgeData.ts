import { ValidateException } from "@/utils/errors";

const MAX_ID = 2_147_483_647;
export const WALLET_BADGE_LABEL_LIMIT = 100;
export const WALLET_BADGE_LABEL_CSV_MAX = WALLET_BADGE_LABEL_LIMIT * 11 - 1;
export const BRAND_RELATION = 2, LABEL_RELATION = 3;
const idOk = (value: unknown): value is number => typeof value === "number"
  && Number.isSafeInteger(value) && value > 0 && value <= MAX_ID;

export interface WalletPublicBadge { id: number; name: string }
export interface WalletPublicBadges { brand: WalletPublicBadge | null; labels: WalletPublicBadge[] }
export interface WalletBadgeProduct {
  id: number; type: number; relationId: number; brandId: number; storeLabelId: string | null;
}
interface BadgeCandidate {
  id: number; type: number; relationId: number; brandId: number | null; labelIds: number[];
}
interface BadgeRelation { productId: number; type: number; relationId: number; active: boolean }
interface BadgeBrand { id: number; name: string; storeId: number; isShow: number; isDel: number }
interface BadgeLabel { id: number; name: string; type: number; relationId: number; styleType: number; status: number; isShow: number }
export interface WalletBadgeLookup {
  relations(rows: readonly BadgeCandidate[]): Promise<BadgeRelation[]>;
  brands(ids: readonly number[]): Promise<BadgeBrand[]>;
  labels(ids: readonly number[], suppliers: readonly number[]): Promise<BadgeLabel[]>;
}

export function walletBadgeLabelIds(value: unknown): number[] {
  if (typeof value !== "string" || value === "" || value.length > WALLET_BADGE_LABEL_CSV_MAX) return [];
  const parts = value.split(",");
  if (parts.length > WALLET_BADGE_LABEL_LIMIT) return [];
  const ids = parts.map(part => /^[1-9][0-9]{0,9}$/u.test(part) && String(Number(part)) === part ? Number(part) : 0);
  // Optional malformed historical metadata cannot widen admission or blank
  // the otherwise valid product page. Preserve only a complete canonical CSV.
  return ids.every(idOk) ? [...new Set(ids)] : [];
}
export function walletBadgeName(value: unknown, max: 100 | 255): string | null {
  return typeof value === "string" && value !== "" && value === value.trim()
    && [...value].length <= max && /[\p{L}\p{N}\p{P}\p{S}]/u.test(value)
    && !/[\p{Cc}\uD800-\uDFFF]/u.test(value)
    && !/(?:(?!\u200d)\p{Cf})/u.test(value) ? value : null;
}
const relationKey = (product: number, type: number, id: number) => product + ":" + type + ":" + id;

/** Exactly one relation batch and at most one batch per metadata catalogue.
 * Never infer membership from a CSV or relation alone, and never add or drop
 * products based on optional metadata. Product order and IDs stay exact. */
export async function resolveWalletPublicBadges(products: readonly WalletBadgeProduct[], lookup: WalletBadgeLookup): Promise<WalletPublicBadges[]> {
  if (products.length > 10 || products.some(row => !idOk(row.id)) || new Set(products.map(row => row.id)).size !== products.length) {
    throw new ValidateException("推荐商品标签页无效");
  }
  const candidates: BadgeCandidate[] = products.map(row => ({
    id: row.id, type: row.type, relationId: row.relationId,
    brandId: idOk(row.brandId) ? row.brandId : null, labelIds: walletBadgeLabelIds(row.storeLabelId),
  }));
  const requested = candidates.filter(row => row.brandId !== null || row.labelIds.length);
  const related = requested.length ? await lookup.relations(requested) : [];
  const active = new Map<string, boolean>();
  for (const row of related) {
    if (!idOk(row.productId) || !idOk(row.relationId) || ![BRAND_RELATION, LABEL_RELATION].includes(row.type)) continue;
    const key = relationKey(row.productId, row.type, row.relationId);
    active.set(key, (active.get(key) ?? true) && row.active === true);
  }
  const admitted = candidates.map(row => ({
    ...row,
    brandId: row.brandId !== null && active.get(relationKey(row.id, BRAND_RELATION, row.brandId)) === true ? row.brandId : null,
    labelIds: row.labelIds.filter(id => active.get(relationKey(row.id, LABEL_RELATION, id)) === true),
  }));
  const brandIds = [...new Set(admitted.flatMap(row => row.brandId === null ? [] : [row.brandId]))];
  const labelIds = [...new Set(admitted.flatMap(row => row.labelIds))];
  const suppliers = [...new Set(admitted.filter(row => row.type === 2 && idOk(row.relationId) && row.labelIds.length).map(row => row.relationId))];
  const [brands, labels] = await Promise.all([
    brandIds.length ? lookup.brands(brandIds) : Promise.resolve([]),
    labelIds.length ? lookup.labels(labelIds, suppliers) : Promise.resolve([]),
  ]);
  const byBrand = new Map(brands.map(row => [row.id, row]));
  const byLabel = new Map(labels.map(row => [row.id, row]));
  return admitted.map(row => {
    const brandRow = row.brandId === null ? undefined : byBrand.get(row.brandId);
    const brandName = brandRow && brandRow.storeId === 0 && brandRow.isShow === 1 && brandRow.isDel === 0
      ? walletBadgeName(brandRow.name, 100) : null;
    const productLabels = row.labelIds.flatMap(id => {
      const label = byLabel.get(id);
      if (!label || label.status !== 1 || label.isShow !== 1 || label.styleType !== 1
        || !(label.type === 0 && label.relationId === 0
          || row.type === 2 && idOk(row.relationId) && label.type === 2 && label.relationId === row.relationId)) return [];
      const name = walletBadgeName(label.name, 255);
      return name === null ? [] : [{ id, name }];
    });
    return { brand: brandRow && brandName !== null ? { id: brandRow.id, name: brandName } : null, labels: productLabels };
  });
}
