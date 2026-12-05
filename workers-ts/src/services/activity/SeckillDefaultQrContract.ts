import { ValidateException } from '@/utils/errors';
import type { SeckillDefaultRequestContext } from './SeckillDefaultRequestContext';
import { renderSeckillDefaultWebsiteQrPng } from './SeckillDefaultWebsiteQrPng';

type Requester = Readonly<{ activityId: number; uid: number; time: string; status: string }>;
export type SeckillDefaultImageQrDescriptor = Readonly<{
  kind: 'image'; requester: Requester; attachmentName: string; cacheKey: string;
  legacyPath: string; destination: string;
}>;
export type SeckillDefaultTemporaryQrDescriptor = Readonly<{
  kind: 'temporary'; requester: Requester; thirdType: string; thirdId: number; cacheKey: string;
  fitsLegacyColumn: boolean; requestedExpirySeconds: number; newsPath: string;
  legacyProviderScene: Readonly<{ action: 'QR_SCENE'; sceneId: number } | { action: 'QR_STR_SCENE'; sceneValue: 0 }>;
}>;
export type SeckillDefaultQrDescriptor = SeckillDefaultImageQrDescriptor | SeckillDefaultTemporaryQrDescriptor;

const invalid = (): never => { throw new ValidateException('秒杀二维码来源参数无效'); };
const id = (value: number, minimum: number) => Number.isSafeInteger(value) && value >= minimum && value <= 2_147_483_647;
function display(value: string): string {
  if (typeof value !== 'string' || value.length > 256 || /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(value)) return invalid();
  return value;
}
function path(requester: Requester, kind: 'image' | 'news'): string {
  const base = kind === 'image' ? '/pages/activity/goods_seckill_details/index' : '/pages/activity/goods_details/index';
  const pairs: Array<[string, string]> = kind === 'image' ? [] : [['type', '1']];
  pairs.push(['id', String(requester.activityId)], ['spid', String(requester.uid)], ['time', requester.time], ['status', requester.status]);
  return `${base}?${pairs.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')}`;
}
function destination(legacyPath: string, siteOrigin: string | undefined, isSsl: boolean): string {
  // This argument must come from separately admitted site configuration;
  // syntax validation here does not prove the configured target's identity.
  if (typeof siteOrigin !== 'string' || siteOrigin.length > 255 || /[\s\\]/u.test(siteOrigin)) return invalid();
  let site: URL;
  try { site = new URL(siteOrigin); } catch { return invalid(); }
  if (!['http:', 'https:'].includes(site.protocol) || site.username || site.password || site.search || site.hash ||
      site.pathname !== '/' || (siteOrigin !== site.origin && siteOrigin !== `${site.origin}/`)) return invalid();
  const target = new URL(legacyPath, site.origin);
  target.protocol = isSsl ? 'https:' : 'http:';
  if (target.href.length > 2048) return invalid();
  return target.href;
}

/** Exact source-branch descriptor from an already admitted successful detail
 * read, separately projected legacy request context and config truthiness.
 * No untrusted query UID, provider issuance, callback authority, attachment
 * ownership or cache existence is inferred by this pure function. */
export function describeSeckillDefaultQr(input: {
  activityId: number; uid: number; request: SeckillDefaultRequestContext;
  shareQrcodeTruthy: boolean; admittedSiteOrigin?: string;
}): SeckillDefaultQrDescriptor {
  if (!id(input.activityId, 1) || !id(input.uid, 0) || !input.request || typeof input.request.isWechat !== 'boolean' ||
      typeof input.request.isSsl !== 'boolean' || typeof input.shareQrcodeTruthy !== 'boolean') return invalid();
  const requester = Object.freeze({ activityId: input.activityId, uid: input.uid,
    time: display(input.request.time), status: display(input.request.status) });
  if (input.shareQrcodeTruthy && input.request.isWechat) {
    // PHP temp callback splits third_type on '-'. Reject ambiguous separator
    // values instead of pretending a concatenated historical key is unique.
    if (requester.time.includes('-') || requester.status.includes('-')) return invalid();
    const thirdType = `seckill-${requester.activityId}-${requester.uid}-${requester.time}-${requester.status}`;
    const legacyProviderScene = requester.uid > 0
      ? Object.freeze({ action: 'QR_SCENE' as const, sceneId: requester.uid })
      : Object.freeze({ action: 'QR_STR_SCENE' as const, sceneValue: 0 as const });
    return Object.freeze({ kind: 'temporary', requester, thirdType, thirdId: requester.uid,
      cacheKey: JSON.stringify([thirdType, requester.uid]), fitsLegacyColumn: [...thirdType].length <= 32,
      requestedExpirySeconds: 30 * 86400, newsPath: path(requester, 'news'), legacyProviderScene });
  }
  const attachmentName = `${requester.activityId}_product_seckill_detail_wap.jpg`, legacyPath = path(requester, 'image');
  return Object.freeze({ kind: 'image', requester, attachmentName,
    // Deliberately activity-only: the first generated valid image is reused
    // across later UID/time/status descriptors in the PHP attachment cache.
    cacheKey: attachmentName, legacyPath, destination: destination(legacyPath, input.admittedSiteOrigin, input.request.isSsl) });
}

/** Actual candidate image bytes, with the source cache identity retained for
 * a separate first-winner storage transaction. This is not a published image
 * or attachment receipt and never substitutes for the temporary branch. */
export async function renderSeckillDefaultQrImageCandidate(descriptor: SeckillDefaultImageQrDescriptor) {
  return { descriptor, ...await renderSeckillDefaultWebsiteQrPng(descriptor.destination) };
}
