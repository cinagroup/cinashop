import { http } from '@/utils/request';
import { decodeWalletRecommendationsV2, type WalletRecommendationBadge, type WalletRecommendationWithBadges } from '@/api/walletRecommendationBadges';
import { WALLET_RECOMMENDATION_LIMIT, WALLET_RECOMMENDATION_MAX_PAGE, walletRecommendationMedia,
  type WalletRecommendationMedia } from '@/api/walletRecommendations';

export interface WalletRecommendationIconLabel extends WalletRecommendationBadge {
  style_type: 1 | 2;
  media: WalletRecommendationMedia;
}
export interface WalletRecommendationWithLabelIcons extends Omit<WalletRecommendationWithBadges, 'labels'> {
  labels: WalletRecommendationIconLabel[];
}
export interface WalletRecommendationIconPage { page: number; count: number; list: WalletRecommendationWithLabelIcons[] }

const invalid = (): never => { throw Error('推荐商品响应无效，请重新读取'); };
const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const exact = (row: Record<string, unknown>, keys: string) => Object.keys(row).sort().join(',') === keys;
const positive = (value: unknown, max = 2147483647): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max;

/** Explicit v3 adds only owner-admitted label icons. Validate every exact
 * variant, then internally project the original id/name badges through the
 * unchanged v2/base decoder (not a v2 wire response). Only independently
 * admitted labels can retain their own name if media is unavailable. */
export function decodeWalletRecommendationsV3(value: unknown, page: number): WalletRecommendationIconPage {
  const envelope = object(value);
  if (!positive(page, WALLET_RECOMMENDATION_MAX_PAGE) || !envelope || !exact(envelope, 'count,limit,list,page,version')
      || envelope.version !== 3 || !Array.isArray(envelope.list) || envelope.list.length > WALLET_RECOMMENDATION_LIMIT) return invalid();
  const projected = Array.from(envelope.list, value => {
    const row = object(value);
    if (!row || !exact(row, 'brand,id,image,image_source,labels,price,recommendation_target,title')
        || !Array.isArray(row.labels) || row.labels.length > 100) return invalid();
    const labels = Array.from(row.labels, value => {
      const label = object(value);
      if (!label || !exact(label, 'icon,icon_source,id,name,style_type') || (label.style_type !== 1 && label.style_type !== 2)
          || typeof label.icon_source !== 'string' || [...label.icon_source].length > 255
          || typeof label.icon !== 'string' || label.icon.length > 8192
          || label.style_type === 1 && (label.icon_source !== '' || label.icon !== '')) return invalid();
      return {
        identity: { id: label.id, name: label.name }, style_type: label.style_type as 1 | 2,
        media: label.style_type === 2 ? walletRecommendationMedia(label.icon_source, label.icon) : { source: '', expiresAt: null },
      };
    });
    return {
      base: { id: row.id, title: row.title, price: row.price, image_source: row.image_source, image: row.image,
        recommendation_target: row.recommendation_target, brand: row.brand, labels: labels.map(label => label.identity) },
      labels,
    };
  });
  const base = decodeWalletRecommendationsV2({
    version: 2, page: envelope.page, limit: envelope.limit, count: envelope.count,
    list: projected.map(row => row.base),
  }, page);
  if (base.list.length !== projected.length) return invalid();
  return {
    page: base.page, count: base.count,
    list: base.list.map((row, index) => {
      const original = projected[index];
      if (row.id !== original.base.id || row.labels.length !== original.labels.length) return invalid();
      return { ...row, labels: row.labels.map((label, labelIndex) => {
        const icon = original.labels[labelIndex];
        if (label.id !== icon.identity.id || label.name !== icon.identity.name) return invalid();
        return { ...label, style_type: icon.style_type, media: icon.media };
      }) };
    }),
  };
}

/** Actual wallet selects this one anonymous page endpoint. Earlier v1/v2
 * transports remain separate compatibility APIs, never fallback or
 * additional per-label reads. */
export async function apiWalletRecommendationsV3(page: number): Promise<WalletRecommendationIconPage> {
  if (!positive(page, WALLET_RECOMMENDATION_MAX_PAGE)) return invalid();
  return decodeWalletRecommendationsV3(await http.get<unknown>('/v2/user/wallet_recommendations/v3',
    { page, limit: WALLET_RECOMMENDATION_LIMIT }, { noAuth: true }), page);
}
