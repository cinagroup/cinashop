import { http } from '@/utils/request';
import { decodeWalletRecommendations, WALLET_RECOMMENDATION_LIMIT, WALLET_RECOMMENDATION_MAX_PAGE,
  type WalletRecommendation } from '@/api/walletRecommendations';

export interface WalletRecommendationBadge { id: number; name: string }
export interface WalletRecommendationWithBadges extends WalletRecommendation {
  brand: WalletRecommendationBadge | null;
  labels: WalletRecommendationBadge[];
}
export interface WalletRecommendationBadgePage { page: number; count: number; list: WalletRecommendationWithBadges[] }

const invalid = (): never => { throw Error('推荐商品响应无效，请重新读取'); };
const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const exact = (row: Record<string, unknown>, keys: string) => Object.keys(row).sort().join(',') === keys;
const positive = (value: unknown, max = 2147483647): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max;

function badge(value: unknown, maximum: number): WalletRecommendationBadge {
  const row = object(value);
  if (!row || !exact(row, 'id,name') || !positive(row.id) || typeof row.name !== 'string' || !row.name
      || row.name !== row.name.trim() || [...row.name].length > maximum || /[\p{Cc}\uD800-\uDFFF]/u.test(row.name)
      || /(?:(?!\u200d)\p{Cf})/u.test(row.name) || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(row.name)) return invalid();
  return { id: row.id, name: row.name };
}

/** Explicit v2 adds only public text metadata. The v1 decoder and default
 * endpoint remain exact; validate every v2 key first, then delegate only
 * the six original row fields to the unchanged base-card authority. */
export function decodeWalletRecommendationsV2(value: unknown, page: number): WalletRecommendationBadgePage {
  const envelope = object(value);
  if (!positive(page, WALLET_RECOMMENDATION_MAX_PAGE) || !envelope || !exact(envelope, 'count,limit,list,page,version')
      || envelope.version !== 2 || !Array.isArray(envelope.list) || envelope.list.length > WALLET_RECOMMENDATION_LIMIT) return invalid();
  const projected = Array.from(envelope.list, value => {
    const row = object(value);
    if (!row || !exact(row, 'brand,id,image,image_source,labels,price,recommendation_target,title')
        || !Array.isArray(row.labels) || row.labels.length > 100) return invalid();
    const brand = row.brand === null ? null : badge(row.brand, 100);
    const ids = new Set<number>();
    const labels = Array.from(row.labels, value => {
      const label = badge(value, 255);
      if (ids.has(label.id)) return invalid();
      ids.add(label.id);
      return label;
    });
    return {
      base: { id: row.id, title: row.title, price: row.price, image_source: row.image_source, image: row.image,
        recommendation_target: row.recommendation_target },
      brand, labels,
    };
  });
  const base = decodeWalletRecommendations({
    version: 1, page: envelope.page, limit: envelope.limit, count: envelope.count,
    list: projected.map(row => row.base),
  }, page);
  return {
    page: base.page, count: base.count,
    list: base.list.map((row, index) => ({ ...row, brand: projected[index].brand, labels: projected[index].labels })),
  };
}

/** The mounted wallet explicitly selects public presentation v2. No additional
 * brand/label queries, fallback v1 request, buyer bearer or owner fields. */
export async function apiWalletRecommendationsV2(page: number): Promise<WalletRecommendationBadgePage> {
  if (!positive(page, WALLET_RECOMMENDATION_MAX_PAGE)) return invalid();
  return decodeWalletRecommendationsV2(await http.get<unknown>('/v2/user/wallet_recommendations/v2',
    { page, limit: WALLET_RECOMMENDATION_LIMIT }, { noAuth: true }), page);
}
