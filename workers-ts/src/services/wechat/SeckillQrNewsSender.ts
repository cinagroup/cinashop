import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { ValidateException } from '@/utils/errors';
import { integralPublicH5Origin } from '../activity/IntegralProductDetailData';
import type { SeckillQrCallbackNews } from './SeckillQrCallbackNews';
import { prepareOfficialCustomerNewsAttempt, type OfficialCustomerNewsResult } from './OfficialCustomerNewsTransport';

export type { OfficialCustomerNewsResult as SeckillQrNewsSendResult } from './OfficialCustomerNewsTransport';

function invalid(): never { throw new ValidateException('秒杀客服图文投递信息无效'); }

function articleUrl(raw: string, origin: string): URL {
  if (typeof raw !== 'string' || raw.length > 2048) return invalid();
  let parsed: URL;
  try { parsed = new URL(raw); } catch { return invalid(); }
  if (parsed.href !== raw || parsed.origin !== origin || parsed.username || parsed.password || parsed.hash) return invalid();
  return parsed;
}

/** Snapshot the verified callback projection before the first await. PHP's
 * StaffClient sends exactly one NewsItem to the scanner with no kf_account. */
function captureNews(news: SeckillQrCallbackNews, origin: string) {
  const { appId, recipient, eventType, eventTime, article } = news;
  if (!origin || !['scan', 'subscribe'].includes(eventType) ||
      !Number.isSafeInteger(eventTime) || eventTime < 1 || !article) return invalid();
  const { title, description, url, image } = article;
  if (typeof title !== 'string' || title.length > 512 || typeof description !== 'string' || description.length > 510) return invalid();
  const target = articleUrl(url, origin);
  if (target.pathname !== '/pages/activity/goods_details/index' ||
      [...target.searchParams.keys()].join(',') !== 'type,id,spid,time,status' || target.searchParams.get('type') !== '1' ||
      !/^[1-9]\d{0,9}$/u.test(target.searchParams.get('id')!) || !/^(0|[1-9]\d{0,9})$/u.test(target.searchParams.get('spid')!)) return invalid();
  if (image !== '') articleUrl(image, origin);
  return { appId, recipient, article: { title, description, url, image } };
}

/** Prepare a transport attempt for an already verified callback. Preparation
 * can fetch a credential-scoped token but never sends customer-service news.
 * The ledger must reserve its attempt before invoking the returned function. */
export async function prepareSeckillQrNewsSend(container: Container, env: Env,
  news: SeckillQrCallbackNews & { readonly expiresAt: number },
  fetcher: typeof fetch = fetch): Promise<() => Promise<OfficialCustomerNewsResult>> {
  const origin = integralPublicH5Origin(env.PUBLIC_H5_ORIGIN);
  const { expiresAt } = news;
  if (!Number.isSafeInteger(expiresAt) || expiresAt < news.eventTime) return invalid();
  const { appId, recipient, article } = captureNews(news, origin);
  return prepareOfficialCustomerNewsAttempt(container, env, appId, recipient, article,
    () => env.PUBLIC_H5_ORIGIN === origin && Math.floor(Date.now() / 1000) <= expiresAt, fetcher);
}
