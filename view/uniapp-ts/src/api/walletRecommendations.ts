import { API_BASE, http } from '@/utils/request';
import { openingAdMedia } from '@/utils/openingAd';

export const WALLET_RECOMMENDATION_LIMIT = 10, WALLET_RECOMMENDATION_MAX_PAGE = 1000;
export interface WalletRecommendationMedia { source: string; expiresAt: number | null }
export interface WalletRecommendationNavigation { destination: string | null; label: string; expiresAt: number | null }
export interface WalletRecommendation {
  id: number; title: string; price: string;
  media: WalletRecommendationMedia; target: WalletRecommendationNavigation;
}
export interface WalletRecommendationPage { page: number; count: number; list: WalletRecommendation[] }

const invalid = (): never => { throw Error('推荐商品响应无效，请重新读取'); };
const object = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
const exact = (v: Record<string, unknown>, keys: string) => Object.keys(v).sort().join(',') === keys;
const int = (v: unknown, min = 1, max = 2147483647): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const emptyMedia = (): WalletRecommendationMedia => ({ source: '', expiresAt: null });
const unavailable = (): WalletRecommendationNavigation => ({ destination: null, label: '商品链接暂不可用，请刷新推荐', expiresAt: null });

/** A published catalogue projection grants no arbitrary attachment access.
 * Accept only its exact persisted reference plus matching, short-lived
 * canonical preview. Conventional public raster URLs are checked with the
 * same portable lexical policy as the opening-ad consumer (no URL global). */
export function walletRecommendationMedia(reference: string, preview: string): WalletRecommendationMedia {
  if (!reference || !preview || reference !== reference.trim() || preview !== preview.trim()) return emptyMedia();
  const stable = /^\/api\/assets\/([1-9]\d{0,9})$/u.exec(reference);
  if (stable) {
    const ticket = /^\/api\/assets\/([1-9]\d{0,9})\?expires=([1-9]\d{0,11})&signature=([A-Za-z0-9_-]{43})$/u.exec(preview);
    const expiresAt = Number(ticket?.[2]) * 1_000;
    if (!ticket || ticket[0] !== preview || ticket[1] !== stable[1] || !int(Number(stable[1]))
        || !Number.isSafeInteger(expiresAt) || expiresAt <= 0) return emptyMedia();
    return { source: preview, expiresAt };
  }
  if (reference !== preview) return emptyMedia();
  const publicImage = openingAdMedia(reference, 'pic', API_BASE);
  return publicImage ? { source: publicImage, expiresAt: null } : emptyMedia();
}
export function walletRecommendationImage(media: WalletRecommendationMedia, now = Date.now()): string {
  if (media.expiresAt === null) return media.source;
  return media.expiresAt > now ? API_BASE + media.source : '';
}

/** Only this dedicated, owner-checked versioned target determines the detail
 * destination. A missing, inconsistent or expired activity is never
 * substituted with a normal product or an activity-list guess. */
export function walletRecommendationTarget(value: unknown, id: number): WalletRecommendationNavigation {
  const target = object(value);
  if (!target || !exact(target, 'ends_at,id,kind,product_id,version') || target.version !== 1 || target.product_id !== id) return unavailable();
  if (target.kind === 'unavailable') return unavailable();
  if (!int(target.id)) return unavailable();
  let expiresAt: number | null = null;
  if (target.ends_at !== null) {
    if (typeof target.ends_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(target.ends_at)) return unavailable();
    expiresAt = Date.parse(target.ends_at);
    if (!Number.isFinite(expiresAt) || new Date(expiresAt).toISOString() !== target.ends_at) return unavailable();
  }
  if (target.kind === 'product' || target.kind === 'presale') {
    if (target.id !== id || expiresAt !== null) return unavailable();
    return target.kind === 'product'
      ? { destination: '/pages/goods/detail?id=' + id, label: '查看详情 ›', expiresAt: null }
      : { destination: '/pages/activity/presaleDetail?id=' + id, label: '预售 · 查看规则 ›', expiresAt: null };
  }
  const routes = { seckill: ['seckillDetail', '秒杀'], bargain: ['bargainDetail', '砍价'], combination: ['detail', '拼团'] } as const;
  if (typeof target.kind !== 'string' || !Object.hasOwn(routes, target.kind) || target.kind === 'seckill' && expiresAt === null) return unavailable();
  const [route, label] = routes[target.kind as keyof typeof routes];
  return { destination: '/pages/activity/' + route + '?id=' + target.id, label: label + ' · 查看详情 ›', expiresAt };
}
export function decodeWalletRecommendations(value: unknown, page: number): WalletRecommendationPage {
  const envelope = object(value);
  if (!int(page, 1, WALLET_RECOMMENDATION_MAX_PAGE) || !envelope || !exact(envelope, 'count,limit,list,page,version')
      || envelope.version !== 1 || envelope.page !== page || envelope.limit !== WALLET_RECOMMENDATION_LIMIT || !int(envelope.count, 0)
      || !Array.isArray(envelope.list)
      || envelope.list.length !== Math.min(WALLET_RECOMMENDATION_LIMIT, Math.max(0, envelope.count - (page - 1) * WALLET_RECOMMENDATION_LIMIT))) return invalid();
  const seen = new Set<number>();
  const list = Array.from(envelope.list, value => {
    const row = object(value);
    if (!row || !exact(row, 'id,image,image_source,price,recommendation_target,title') || !int(row.id) || seen.has(row.id)
        || typeof row.title !== 'string' || !row.title || row.title !== row.title.trim() || [...row.title].length > 256 || /[\u0000-\u001f\u007f]/u.test(row.title)
        || typeof row.price !== 'string' || row.price !== row.price.trim() || !/^(?:0|[1-9]\d{0,9})\.\d{2}$/u.test(row.price)
        || typeof row.image_source !== 'string' || [...row.image_source].length > 256 || typeof row.image !== 'string' || row.image.length > 8192) return invalid();
    seen.add(row.id);
    return { id: row.id, title: row.title, price: row.price,
      media: walletRecommendationMedia(row.image_source, row.image), target: walletRecommendationTarget(row.recommendation_target, row.id) };
  });
  return { page, count: envelope.count, list };
}
/** The legacy wallet's storefront recommendations are public even when the
 * wallet balance itself is signed. No buyer identity, View selector, cookie
 * credentials, auth-clear, telemetry or cart mutation enters this request. */
export async function apiWalletRecommendations(page: number): Promise<WalletRecommendationPage> {
  if (!int(page, 1, WALLET_RECOMMENDATION_MAX_PAGE)) return invalid();
  return decodeWalletRecommendations(await http.get<unknown>('/v2/user/wallet_recommendations',
    { page, limit: WALLET_RECOMMENDATION_LIMIT }, { noAuth: true }), page);
}
