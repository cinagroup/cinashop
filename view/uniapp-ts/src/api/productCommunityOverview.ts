import { http } from '@/utils/request';
import { walletRecommendationMedia, type WalletRecommendationMedia } from '@/api/walletRecommendations';

export const PRODUCT_COMMUNITY_LIMIT = 10;
export const PRODUCT_COMMUNITY_MAX_PAGE = 1001;
export interface ProductCommunityIdentity {
  id: number; title: string; reference: string; media: WalletRecommendationMedia;
}
export interface ProductCommunityPost {
  id: number; title: string; contentType: 1 | 2; media: WalletRecommendationMedia;
}
export interface ProductCommunityOverview {
  productId: number; page: number; count: number; product: ProductCommunityIdentity | null; list: ProductCommunityPost[];
}
const invalid = (): never => { throw Error('商品晒单响应无效，请重新读取'); };
const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const exact = (row: Record<string, unknown>, keys: string) => Object.keys(row).sort().join(',') === keys;
const integer = (value: unknown, minimum = 1, maximum = 2_147_483_647): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;

function title(value: unknown, maximum: number, allowEmpty = false): string {
  if (typeof value !== 'string' || value !== value.trim() || [...value].length > maximum
      || /[\p{Cc}\uD800-\uDFFF]/u.test(value) || /(?:(?!\u200d)\p{Cf})/u.test(value)
      || (!(allowEmpty && value === '') && !/[\p{L}\p{N}\p{P}\p{S}]/u.test(value))) return invalid();
  return value;
}
function picture(source: unknown, preview: unknown, maximum: number) {
  if (typeof source !== 'string' || [...source].length > maximum || typeof preview !== 'string' || preview.length > 8192) return invalid();
  const media = walletRecommendationMedia(source, preview);
  return { media, reference: media.source ? source : '' };
}

/** This exact anonymous version adds independent public product identity to
 * the existing relation/count scope. No actor, author, price, text body or
 * social action fields. Bounded denied media omits only that visual slot. */
export function decodeProductCommunityOverview(value: unknown, productId: number, page: number): ProductCommunityOverview {
  const row = record(value);
  if (!integer(productId) || !integer(page, 1, PRODUCT_COMMUNITY_MAX_PAGE)
      || !row || !exact(row, 'count,limit,list,page,product,product_id,version') || row.version !== 2
      || row.product_id !== productId || row.page !== page || row.limit !== PRODUCT_COMMUNITY_LIMIT
      || !integer(row.count, 0) || !Array.isArray(row.list)
      || row.list.length !== Math.min(PRODUCT_COMMUNITY_LIMIT, Math.max(0, row.count - (page - 1) * PRODUCT_COMMUNITY_LIMIT))) return invalid();
  let product: ProductCommunityIdentity | null = null;
  if (row.product !== null) {
    const identity = record(row.product);
    if (!identity || !exact(identity, 'id,image,image_source,title') || identity.id !== productId) return invalid();
    product = { id: productId, title: title(identity.title, 256), ...picture(identity.image_source, identity.image, 256) };
  }
  const ids = new Set<number>();
  const list = Array.from(row.list, (value): ProductCommunityPost => {
    const post = record(value);
    if (!post || !exact(post, 'content_type,id,image,image_source,title') || !integer(post.id)
        || ids.has(post.id) || post.content_type !== 1 && post.content_type !== 2) return invalid();
    ids.add(post.id);
    return { id: post.id, title: title(post.title, 255, true), contentType: post.content_type, media: picture(post.image_source, post.image, 255).media };
  });
  return { productId, page, count: row.count, product, list };
}

export async function apiProductCommunityOverview(productId: number, page: number): Promise<ProductCommunityOverview> {
  if (!integer(productId) || !integer(page, 1, PRODUCT_COMMUNITY_MAX_PAGE)) return invalid();
  return decodeProductCommunityOverview(await http.get<unknown>(`/v2/product/${productId}/community_overview`,
    { page, limit: PRODUCT_COMMUNITY_LIMIT }, { noAuth: true }), productId, page);
}
