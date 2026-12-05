import { ValidateException } from "@/utils/errors";

const MAX_ID = 2_147_483_647;
export const PRODUCT_COMMUNITY_PAGE_LIMIT = 10;

export function communityPublicId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= MAX_ID;
}

export function productCommunityOverviewRequest(rawId: unknown, query: URLSearchParams) {
  if (typeof rawId !== "string" || !/^[1-9][0-9]{0,9}$/u.test(rawId)
    || !communityPublicId(Number(rawId)) || String(Number(rawId)) !== rawId) {
    throw new ValidateException("商品晒单商品标识无效");
  }
  const page = query.get("page");
  // Preserve the existing relation read's maximum 10,000-row offset,
  // but require exact singular arguments for this ten-card version.
  if ([...query.keys()].length !== 2 || query.getAll("page").length !== 1 || query.getAll("limit").length !== 1
    || !page || !/^[1-9][0-9]{0,3}$/u.test(page) || String(Number(page)) !== page || Number(page) > 1001
    || query.get("limit") !== "10") throw new ValidateException("商品晒单分页参数无效");
  return { product_id: Number(rawId), page: Number(page), limit: PRODUCT_COMMUNITY_PAGE_LIMIT } as const;
}

/** Titles are plain bounded display text. A malformed post keeps its real
 * counted identity but no guessed title; a header without a title is absent. */
export function communityOverviewTitle(value: unknown, max: 255 | 256): string {
  if (typeof value !== "string" || [...value].length > max
    || /[\p{Cc}\uD800-\uDFFF]/u.test(value) || /(?:(?!\u200d)\p{Cf})/u.test(value)) return "";
  const title = value.trim();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(title) ? title : "";
}

export function communityOverviewAssetId(reference: string): number | null {
  const match = /^\/api\/assets\/([1-9][0-9]{0,9})$/u.exec(reference);
  if (!match || match[0] !== reference || !communityPublicId(Number(match[1]))) return null;
  return Number(match[1]);
}

export type CommunityUserAsset = { id: number; type: number | null; relationId: number;
  module: number; file: number; imageType: number; name: string; dir: string; mime: string };

/** Existing UGC authority: a published user's picture can only sign that
 * persisted author's own canonical raster attachment, never product media
 * ownership, an arbitrary private upload, or a request-supplied actor. */
export function communityOverviewUserAssetAllowed(reference: string, uid: number, asset: CommunityUserAsset | undefined): boolean {
  const id = communityOverviewAssetId(reference);
  if (id === null || !communityPublicId(uid) || !asset || asset.id !== id || asset.type !== 3 || asset.relationId !== uid
    || asset.module !== 3 || asset.file !== 1 || asset.imageType !== 8 || asset.dir !== reference
    || !asset.name.startsWith(`attachments/user/${uid}/`) || asset.name.split("/").some(part => part === "." || part === "..")
    || /[\\\u0000-\u001f\u007f]/u.test(asset.name)) return false;
  const ext = /\.(jpe?g|png|webp|gif)$/iu.exec(asset.name)?.[1]?.toLowerCase();
  const mime = asset.mime.trim().toLowerCase().replace(/^image\/jpg$/u, "image/jpeg");
  return !!ext && (!mime || mime === `image/${ext === "jpg" ? "jpeg" : ext}`);
}

/** Pictures are optional. If the signer is unavailable, preserve admitted
 * conventional public sources but never send a bare private asset identity. */
export async function renderCommunityOverviewPairs(references: readonly string[],
  render: (sources: readonly string[]) => Promise<string[]>,
  pair: (source: string, preview: string, now: number) => { image_source: string; image: string }) {
  if (references.length > PRODUCT_COMMUNITY_PAGE_LIMIT + 1) throw new ValidateException("商品晒单图片容量无效");
  let previews: string[];
  try { previews = await render(references); }
  catch { previews = references.map(source => source.startsWith("/api/assets/") ? "" : source); }
  const now = Date.now();
  return references.map((source, index) => pair(source, previews[index] ?? "", now));
}
