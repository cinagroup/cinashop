import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { integralPublicH5Origin } from '../activity/IntegralProductDetailData';
import { readLegacyShareProvider } from '../other/LegacyShareProviderRead';
import { readOfficialAccountCredentials } from './OfficialAccountRuntimeConfig';
import { readOfficialShareAccessToken } from './OfficialAccountShareAccessToken';
import { boundedProductShareFetch } from './ProductShareProviderPolicy';
import type { SeckillQrCallbackNews } from './SeckillQrCallbackNews';

export type SeckillQrNewsSendResult =
  | Readonly<{ outcome: 'accepted' }>
  | Readonly<{ outcome: 'not_submitted' }>
  | Readonly<{ outcome: 'unknown' }>
  | Readonly<{ outcome: 'rejected'; code: number }>;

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
  if (!origin || typeof appId !== 'string' || !appId || appId.length > 64 ||
      typeof recipient !== 'string' || !recipient || new TextEncoder().encode(recipient).length > 128 ||
      /[\u0000-\u001f\u007f]/u.test(recipient) || !['scan', 'subscribe'].includes(eventType) ||
      !Number.isSafeInteger(eventTime) || eventTime < 1 || !article) return invalid();
  const { title, description, url, image } = article;
  if (typeof title !== 'string' || title.length > 512 || typeof description !== 'string' || description.length > 510) return invalid();
  const target = articleUrl(url, origin);
  if (target.pathname !== '/pages/activity/goods_details/index' ||
      [...target.searchParams.keys()].join(',') !== 'type,id,spid,time,status' || target.searchParams.get('type') !== '1' ||
      !/^[1-9]\d{0,9}$/u.test(target.searchParams.get('id')!) || !/^(0|[1-9]\d{0,9})$/u.test(target.searchParams.get('spid')!)) return invalid();
  if (image !== '') articleUrl(image, origin);
  const body = JSON.stringify({ msgtype: 'news', touser: recipient, news: { articles: [{ title, description, url, picurl: image }] } });
  return { appId, body };
}

async function sendOnce(fetcher: typeof fetch, endpoint: URL, body: string): Promise<SeckillQrNewsSendResult> {
  try {
    const response = await readLegacyShareProvider(fetcher, endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    }, { json: 64 * 1024, image: 0, timeout: 8000 });
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (mime !== 'application/json' && mime !== 'text/plain') return { outcome: 'unknown' };
    const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(await response.arrayBuffer()));
    if (!data || typeof data !== 'object' || Array.isArray(data) || !('errcode' in data) ||
        typeof data.errcode !== 'number' || !Number.isSafeInteger(data.errcode)) return { outcome: 'unknown' };
    const message = 'errmsg' in data ? data.errmsg : undefined;
    if (message !== undefined && typeof message !== 'string') return { outcome: 'unknown' };
    if (response.ok && data.errcode === 0 && (message === undefined || message.toLowerCase() === 'ok')) return { outcome: 'accepted' };
    // A server failure, malformed response or conflicting acceptance evidence
    // leaves submission uncertain. No body or provider URL escapes this boundary.
    if ((response.ok || [400, 401, 403].includes(response.status)) && data.errcode > 0 && data.errcode <= 2_147_483_647 &&
        !('msgid' in data) && (message === undefined || message.toLowerCase() !== 'ok')) {
      return { outcome: 'rejected', code: data.errcode };
    }
  } catch { /* Includes ambiguous network failures after the POST began. */ }
  return { outcome: 'unknown' };
}

/** Prepare a transport attempt for an already verified callback. Preparation
 * can fetch a credential-scoped token but never sends customer-service news.
 * The ledger must reserve its attempt before invoking the returned function. */
export async function prepareSeckillQrNewsSend(container: Container, env: Env,
  news: SeckillQrCallbackNews & { readonly expiresAt: number },
  fetcher: typeof fetch = fetch): Promise<() => Promise<SeckillQrNewsSendResult>> {
  const origin = integralPublicH5Origin(env.PUBLIC_H5_ORIGIN);
  const { expiresAt } = news;
  if (!Number.isSafeInteger(expiresAt) || expiresAt < news.eventTime) return invalid();
  const { appId, body } = captureNews(news, origin);
  let token: string, credentialStamp: string;
  try {
    const credentials = await readOfficialAccountCredentials(container, env);
    if (credentials.appId !== appId) return invalid();
    credentialStamp = credentials.stamp;
    token = await readOfficialShareAccessToken(env, credentials, boundedProductShareFetch(fetcher));
    if (typeof token !== 'string' || !token || token.length > 4096 || /[\s\u0000-\u001f\u007f]/u.test(token)) return invalid();
  } catch { throw new ServiceUnavailableException('秒杀客服图文投递凭据不可用'); }

  const endpoint = new URL('https://api.weixin.qq.com/cgi-bin/message/custom/send');
  endpoint.searchParams.set('access_token', token);
  const submit = async (): Promise<SeckillQrNewsSendResult> => {
    try {
      const current = await readOfficialAccountCredentials(container, env);
      if (current.appId !== appId || current.stamp !== credentialStamp || env.PUBLIC_H5_ORIGIN !== origin) {
        return { outcome: 'not_submitted' };
      }
    } catch { return { outcome: 'not_submitted' }; }
    // The reservation and credential read can both wait past the ticket deadline.
    if (Math.floor(Date.now() / 1000) > expiresAt) return { outcome: 'not_submitted' };
    return sendOnce(fetcher, endpoint, body);
  };
  let attempt: Promise<SeckillQrNewsSendResult> | undefined;
  return () => attempt ??= Promise.resolve().then(submit).then(result => Object.freeze(result));
}
