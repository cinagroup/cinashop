import { http } from '@/utils/request';
import { decodeWalletRecommendationsV3, type WalletRecommendationWithLabelIcons } from '@/api/walletRecommendationLabelIcons';
import { WALLET_RECOMMENDATION_LIMIT, WALLET_RECOMMENDATION_MAX_PAGE, walletRecommendationMedia,
  type WalletRecommendationMedia } from '@/api/walletRecommendations';

export interface WalletRecommendationActivityFrame {
  id: number; name: string; endsAt: number; media: WalletRecommendationMedia;
}
export interface WalletRecommendationWithActivityFrame extends WalletRecommendationWithLabelIcons {
  activityFrame: WalletRecommendationActivityFrame | null;
}
export interface WalletRecommendationFramePage { page: number; count: number; list: WalletRecommendationWithActivityFrame[] }

const invalid = (): never => { throw Error('推荐商品响应无效，请重新读取'); };
const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const exact = (row: Record<string, unknown>, keys: string) => Object.keys(row).sort().join(',') === keys;
const positive = (value: unknown, max = 2147483647): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max;

function activityFrame(value: unknown): WalletRecommendationActivityFrame | null {
  if (value === null) return null;
  const frame = object(value);
  if (!frame || !exact(frame, 'ends_at,id,image,image_source,name') || !positive(frame.id)
      || typeof frame.name !== 'string' || !frame.name || frame.name !== frame.name.trim() || [...frame.name].length > 255
      || /[\p{Cc}\uD800-\uDFFF]/u.test(frame.name) || /(?:(?!\u200d)\p{Cf})/u.test(frame.name) || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(frame.name)
      || typeof frame.ends_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/u.test(frame.ends_at)
      || typeof frame.image_source !== 'string' || [...frame.image_source].length > 255
      || typeof frame.image !== 'string' || frame.image.length > 8192) return invalid();
  const endsAt = Date.parse(frame.ends_at);
  // Persisted stop timestamps are positive int32 seconds; the exclusive
  // deadline is the first millisecond of the following second.
  if (!Number.isFinite(endsAt) || endsAt < 2_000 || endsAt > 2_147_483_648_000
      || new Date(endsAt).toISOString() !== frame.ends_at) return invalid();
  const media = walletRecommendationMedia(frame.image_source, frame.image);
  return media.source ? { id: frame.id, name: frame.name, endsAt, media } : null;
}

/** Explicit v4 adds only an independently admitted currently-active picture
 * decoration. Project the exact old v3 row into the unchanged older decoders,
 * then bind the decoration to the matching admitted product, not its position
 * alone. A bounded but unavailable media pair never drops an otherwise valid
 * card or supplies a new destination. */
export function decodeWalletRecommendationsV4(value: unknown, page: number): WalletRecommendationFramePage {
  const envelope = object(value);
  if (!positive(page, WALLET_RECOMMENDATION_MAX_PAGE) || !envelope || !exact(envelope, 'count,limit,list,page,version')
      || envelope.version !== 4 || !Array.isArray(envelope.list) || envelope.list.length > WALLET_RECOMMENDATION_LIMIT) return invalid();
  const projected = Array.from(envelope.list, value => {
    const row = object(value);
    if (!row || !exact(row, 'activity_frame,brand,id,image,image_source,labels,price,recommendation_target,title')) return invalid();
    return {
      base: { id: row.id, title: row.title, price: row.price, image_source: row.image_source, image: row.image,
        recommendation_target: row.recommendation_target, brand: row.brand, labels: row.labels },
      frame: activityFrame(row.activity_frame),
    };
  });
  const base = decodeWalletRecommendationsV3({
    version: 3, page: envelope.page, limit: envelope.limit, count: envelope.count, list: projected.map(row => row.base),
  }, page);
  if (base.list.length !== projected.length) return invalid();
  return {
    page: base.page, count: base.count,
    list: base.list.map((row, index) => {
      const original = projected[index];
      if (row.id !== original.base.id) return invalid();
      return { ...row, activityFrame: original.frame };
    }),
  };
}

/** Exactly one anonymous current page read, never a fallback or per-frame
 * request. The three earlier compatibility APIs remain separately available. */
export async function apiWalletRecommendationsV4(page: number): Promise<WalletRecommendationFramePage> {
  if (!positive(page, WALLET_RECOMMENDATION_MAX_PAGE)) return invalid();
  return decodeWalletRecommendationsV4(await http.get<unknown>('/v2/user/wallet_recommendations/v4',
    { page, limit: WALLET_RECOMMENDATION_LIMIT }, { noAuth: true }), page);
}
