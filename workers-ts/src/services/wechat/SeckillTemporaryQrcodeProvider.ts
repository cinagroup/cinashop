import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { cacheDelete, cacheGet, cacheSet } from '@/utils/cache';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';
import type { SeckillDefaultTemporaryQrDescriptor } from '../activity/SeckillDefaultQrContract';
import { officialCredentialCacheKey, readOfficialAccountCredentials, type OfficialAccountCredentials } from './OfficialAccountRuntimeConfig';
import { boundedProductShareFetch } from './ProductShareProviderPolicy';

const INVALID_TOKEN_CODES = new Set([40001, 40014, 42001]);

/** Only operations known to have issued no ticket can release a reservation. */
export class SeckillQrNotIssuedError extends ServiceUnavailableException {
  constructor(message: string) {
    super(message);
    this.name = 'SeckillQrNotIssuedError';
  }
}
class SeckillRejectedTokenError extends SeckillQrNotIssuedError {}

async function beforeSeckillIssue<T>(message: string, operation: () => T | Promise<T>): Promise<T> {
  try { return await operation(); }
  catch { throw new SeckillQrNotIssuedError(message); }
}

function seckillRequestBody(descriptor: SeckillDefaultTemporaryQrDescriptor) {
  const { uid, activityId, time, status } = descriptor.requester;
  const scene = descriptor.legacyProviderScene;
  if (descriptor.kind !== 'temporary' || !descriptor.fitsLegacyColumn || !Number.isSafeInteger(activityId) || activityId < 1 || activityId > 2147483647 ||
      !Number.isSafeInteger(uid) || uid < 0 || uid > 2147483647 || descriptor.thirdId !== uid ||
      [time, status].some(value => typeof value !== 'string' || /[-\u0000-\u001f\u007f\ud800-\udfff]/u.test(value)) ||
      descriptor.thirdType !== `seckill-${activityId}-${uid}-${time}-${status}` || [...descriptor.thirdType].length > 32 ||
      descriptor.cacheKey !== JSON.stringify([descriptor.thirdType, uid]) ||
      descriptor.requestedExpirySeconds !== 30 * 86400 ||
      (uid > 0 ? scene.action !== 'QR_SCENE' || scene.sceneId !== uid : scene.action !== 'QR_STR_SCENE' || scene.sceneValue !== 0)) {
    throw new ValidateException('秒杀临时二维码来源无效');
  }
  return {
    action_name: scene.action,
    action_info: { scene: scene.action === 'QR_SCENE' ? { scene_id: scene.sceneId } : { scene_str: scene.sceneValue } },
    expire_seconds: descriptor.requestedExpirySeconds,
  };
}

function readSeckillTicket(data: Record<string, unknown>, response: Response) {
  if ((response.ok || [400, 401, 403].includes(response.status)) && typeof data.errcode === 'number' &&
      INVALID_TOKEN_CODES.has(data.errcode) && !('ticket' in data) && !('url' in data) && !('expire_seconds' in data)) {
    throw new SeckillRejectedTokenError('秒杀分享公众号凭据已被拒绝');
  }
  if (!response.ok || (data.errcode !== undefined && data.errcode !== 0)) {
    throw new ServiceUnavailableException('生成秒杀临时二维码失败');
  }
  return validateSeckillTicketFields(data.ticket, data.url, data.expire_seconds);
}

export function validateSeckillTicketFields(ticket: unknown, qrcodeUrl: unknown, expireSeconds: unknown) {
  if (typeof ticket !== 'string' || !ticket.trim() || ticket.length > 255 || /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(ticket) ||
      typeof qrcodeUrl !== 'string' || !/^https?:\/\//u.test(qrcodeUrl) || qrcodeUrl.length > 255 || /[\s\\\u0000-\u001f\u007f]/u.test(qrcodeUrl) ||
      typeof expireSeconds !== 'number' || !Number.isSafeInteger(expireSeconds) || expireSeconds < 1 || expireSeconds > 30 * 86400) {
    throw new ValidateException('微信返回的秒杀临时二维码数据无效');
  }
  let target: URL;
  try { target = new URL(qrcodeUrl); } catch { throw new ValidateException('微信返回的二维码网址无效'); }
  if (target.username || target.password) throw new ValidateException('微信返回的二维码网址无效');
  // PHP urlencode uses form encoding and also escapes the asterisk.
  const query = new URLSearchParams({ ticket }).toString().replace(/\*/g, '%2A');
  const url = `https://mp.weixin.qq.com/cgi-bin/showqrcode?${query}`;
  if (url.length > 255) throw new ValidateException('微信返回的二维码字段超过旧库长度限制');
  return { ticket, url, qrcodeUrl, expireSeconds };
}

async function readProviderJson(response: Response): Promise<Record<string, unknown>> {
  // Both token and create responses have already passed the bounded transport.
  const value: unknown = await response.json().catch(() => undefined);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidateException('微信接口返回数据格式错误');
  return value as Record<string, unknown>;
}

export class SeckillTemporaryQrcodeProvider {
  private readonly send: typeof fetch;

  constructor(private readonly container: Container, private readonly env: Env, fetcher: typeof fetch = fetch) {
    this.send = boundedProductShareFetch(fetcher);
  }

  private async assertCurrentCredentials(expected: OfficialAccountCredentials) {
    const current = await readOfficialAccountCredentials(this.container, this.env);
    if (current.stamp !== expected.stamp) throw new ValidateException('公众号账户配置已变化');
  }

  private async getAccessToken(credentials: OfficialAccountCredentials, refresh: boolean) {
    const key = officialCredentialCacheKey(credentials, 'access-token');
    if (!refresh) {
      const cached = await cacheGet<string>(key, this.env);
      if (cached) return cached;
    }
    const endpoint = new URL('https://api.weixin.qq.com/cgi-bin/token');
    endpoint.search = new URLSearchParams({ grant_type: 'client_credential', appid: credentials.appId, secret: credentials.secret }).toString();
    const response = await this.send(endpoint, { method: 'GET' });
    const data = await readProviderJson(response);
    const token = data.access_token;
    const ttl = data.expires_in ?? 7200;
    if (!response.ok || (data.errcode !== undefined && data.errcode !== 0) || typeof token !== 'string' || !token ||
        typeof ttl !== 'number' || !Number.isSafeInteger(ttl) || ttl < 1) {
      throw new ValidateException('获取公众号凭据失败');
    }
    await cacheSet(key, token, this.env, Math.max(60, ttl - 200));
    return token;
  }

  async requestTemporarySeckill(
    descriptor: SeckillDefaultTemporaryQrDescriptor,
    expectedAppId: string,
    expectedCredentialStamp?: string,
    authorizePost?: () => Promise<void>,
  ) {
    const body = await beforeSeckillIssue('秒杀临时二维码来源无效', () => seckillRequestBody(descriptor));
    const credentials = await beforeSeckillIssue('秒杀分享公众号凭据不可用', () => readOfficialAccountCredentials(this.container, this.env));
    if (!expectedAppId || expectedAppId !== credentials.appId ||
        (expectedCredentialStamp !== undefined && expectedCredentialStamp !== credentials.stamp)) {
      throw new SeckillQrNotIssuedError('秒杀分享公众号账户配置已变化');
    }
    const refreshToken = (force: boolean) => beforeSeckillIssue('获取秒杀分享公众号凭据失败',
      () => this.getAccessToken(credentials, force));
    const checkBeforePost = () => beforeSeckillIssue('秒杀分享公众号账户配置已变化',
      () => this.assertCurrentCredentials(credentials));
    const create = async (token: string) => {
      await checkBeforePost();
      if (authorizePost) await beforeSeckillIssue('秒杀分享资格已变化', authorizePost);
      const endpoint = new URL('https://api.weixin.qq.com/cgi-bin/qrcode/create');
      endpoint.searchParams.set('access_token', token);
      const response = await this.send(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      }).catch(() => { throw new ServiceUnavailableException('秒杀临时二维码请求结果待确认'); });
      const issued = readSeckillTicket(await readProviderJson(response), response);
      const issuedAt = Math.floor(Date.now() / 1000);
      await this.assertCurrentCredentials(credentials);
      return { ...issued, issuedAt, appId: credentials.appId, credentialStamp: credentials.stamp };
    };
    const token = await refreshToken(false);
    try { return await create(token); }
    catch (error) {
      if (!(error instanceof SeckillRejectedTokenError)) throw error;
      await checkBeforePost();
      await beforeSeckillIssue('秒杀分享公众号凭据刷新失败', () => cacheDelete(officialCredentialCacheKey(credentials, 'access-token'), this.env));
      return create(await refreshToken(true));
    }
  }
}
