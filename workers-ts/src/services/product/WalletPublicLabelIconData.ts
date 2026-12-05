import { ValidateException } from "@/utils/errors";
import { BRAND_RELATION, LABEL_RELATION, WALLET_BADGE_LABEL_LIMIT, walletBadgeLabelIds, walletBadgeName,
  type WalletBadgeLookup, type WalletBadgeProduct, type WalletPublicBadge } from "./WalletPublicBadgeData";

const MAX_ID = 2_147_483_647;
const MAX_ICON_CANDIDATES = 10 * WALLET_BADGE_LABEL_LIMIT;
const idOk = (value: unknown): value is number => typeof value === "number"
  && Number.isSafeInteger(value) && value > 0 && value <= MAX_ID;
type BadgeCandidate = Parameters<WalletBadgeLookup["relations"]>[0][number];
type BadgeLabel = Awaited<ReturnType<WalletBadgeLookup["labels"]>>[number];
export interface WalletLabelIconLookup extends Omit<WalletBadgeLookup, "labels"> {
  labels(ids: readonly number[], suppliers: readonly number[]): Promise<Array<BadgeLabel & { icon: string }>>;
}

// Internal persisted icon candidates never escape the final narrow DTO.
export type WalletLabelIconSnapshotLabel = WalletPublicBadge & (
  { style_type: 1 } | { style_type: 2; rawIcon: string; type: number; relationId: number });
export interface WalletLabelIconSnapshot { brand: WalletPublicBadge | null; labels: WalletLabelIconSnapshotLabel[] }
export type WalletLabelIconPicture = { labelId: number; image: string; type: number; relationId: number };
export interface WalletLabelIconPair { icon_source: string; icon: string }
export interface WalletLabelIconDto extends WalletPublicBadge, WalletLabelIconPair { style_type: 1 | 2 }

const relationKey = (product: number, type: number, id: number) => product + ":" + type + ":" + id;

/** Exactly one relation batch and at most one batch per metadata catalogue.
 * Never infer membership from a CSV or relation alone, and never add or drop
 * products based on optional metadata. Product order and IDs stay exact. */
export async function resolveWalletPublicLabelIcons(products: readonly WalletBadgeProduct[], lookup: WalletLabelIconLookup): Promise<WalletLabelIconSnapshot[]> {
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
    const productLabels = row.labelIds.flatMap<WalletLabelIconSnapshotLabel>(id => {
      const label = byLabel.get(id);
      if (!label || label.status !== 1 || label.isShow !== 1 || (label.styleType !== 1 && label.styleType !== 2)
        || !(label.type === 0 && label.relationId === 0
          || row.type === 2 && idOk(row.relationId) && label.type === 2 && label.relationId === row.relationId)) return [];
      const name = walletBadgeName(label.name, 255);
      if (name === null) return [];
      return label.styleType === 1
        ? [{ id, name, style_type: 1 as const }]
        : [{ id, name, style_type: 2 as const, rawIcon: label.icon, type: label.type, relationId: label.relationId }];
    });
    return { brand: brandRow && brandName !== null ? { id: brandRow.id, name: brandName } : null, labels: productLabels };
  });
}

/** Only independently admitted true image labels can reach media authority.
 * Dedup per persisted label ID, retaining the LABEL owner for every slot. */
export function collectWalletLabelIconPictures(badges: readonly WalletLabelIconSnapshot[],
  pictureInput: (value: unknown) => string): WalletLabelIconPicture[] {
  if (badges.length > 10 || badges.some(row => row.labels.length > WALLET_BADGE_LABEL_LIMIT)) {
    throw new ValidateException("推荐商品标签图标超过容量");
  }
  const pictures = new Map<number, WalletLabelIconPicture>();
  for (const row of badges) for (const label of row.labels) {
    if (label.style_type !== 2 || !idOk(label.id)
      || !(label.type === 0 && label.relationId === 0 || label.type === 2 && idOk(label.relationId))) continue;
    const image = typeof label.rawIcon === "string" && [...label.rawIcon].length <= 255 ? pictureInput(label.rawIcon) : "";
    const previous = pictures.get(label.id);
    if (previous && (previous.image !== image || previous.type !== label.type || previous.relationId !== label.relationId)) {
      // A real persisted label PK is unique; any inconsistent internal
      // duplicate cannot authorize either proposed icon.
      pictures.set(label.id, { ...previous, image: "" });
    } else if (!previous) pictures.set(label.id, { labelId: label.id, image, type: label.type, relationId: label.relationId });
  }
  if (pictures.size > MAX_ICON_CANDIDATES) throw new ValidateException("推荐商品标签图标超过容量");
  return [...pictures.values()];
}

/** Input references already passed persisted owner/attachment authority in
 * the RR snapshot. Optional icon signing failure is independent from base
 * product media: never send an unsigned canonical asset; retain only a safe
 * conventional same-reference preview if available. */
export async function renderWalletLabelIconPairs(
  refs: readonly { labelId: number; source: string }[],
  render: (references: readonly string[]) => Promise<string[]>,
  pair: (source: string, preview: string) => { image_source: string; image: string },
): Promise<Map<number, WalletLabelIconPair>> {
  if (refs.length > MAX_ICON_CANDIDATES || refs.some(row => !idOk(row.labelId))
    || new Set(refs.map(row => row.labelId)).size !== refs.length) {
    throw new ValidateException("推荐商品标签图标容量或身份无效");
  }
  if (!refs.length) return new Map();
  const sources = refs.map(row => row.source);
  let previews: string[];
  try { previews = await render(sources); }
  catch { previews = sources.map(source => source.startsWith("/api/assets/") ? "" : source); }
  return new Map(refs.map((row, index) => {
    const admitted = pair(row.source, previews[index] ?? "");
    return [row.labelId, { icon_source: admitted.image_source, icon: admitted.image }];
  }));
}

export function walletLabelIconDto(label: WalletLabelIconSnapshotLabel, pairs: ReadonlyMap<number, WalletLabelIconPair>): WalletLabelIconDto {
  const pair = label.style_type === 2 ? pairs.get(label.id) : undefined;
  return { id: label.id, name: label.name, style_type: label.style_type,
    icon_source: pair?.icon_source && pair.icon ? pair.icon_source : "",
    icon: pair?.icon_source && pair.icon ? pair.icon : "" };
}
