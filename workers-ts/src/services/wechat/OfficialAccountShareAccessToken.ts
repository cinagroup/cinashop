import type { Env } from '@/env';
import { cacheGet, cacheSet } from '@/utils/cache';
import { ValidateException } from '@/utils/errors';
import { officialCredentialCacheKey, type OfficialAccountCredentials } from './OfficialAccountRuntimeConfig';

export async function readOfficialShareJson(response: Response): Promise<Record<string, unknown>> {
  // Both token and create responses have already passed the bounded transport.
  const value: unknown = await response.json().catch(() => undefined);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidateException('微信接口返回数据格式错误');
  return value as Record<string, unknown>;
}

/** The QR and active news endpoints use the same credential-stamped token.
 * The caller supplies its bounded official-account GET transport. */
export async function readOfficialShareAccessToken(env: Env, credentials: OfficialAccountCredentials,
  send: typeof fetch, refresh = false): Promise<string> {
  const key = officialCredentialCacheKey(credentials, 'access-token');
  if (!refresh) {
    const cached = await cacheGet<string>(key, env);
    if (cached) return cached;
  }
  const endpoint = new URL('https://api.weixin.qq.com/cgi-bin/token');
  endpoint.search = new URLSearchParams({ grant_type: 'client_credential', appid: credentials.appId, secret: credentials.secret }).toString();
  const response = await send(endpoint, { method: 'GET' });
  const data = await readOfficialShareJson(response);
  const token = data.access_token;
  const ttl = data.expires_in ?? 7200;
  if (!response.ok || (data.errcode !== undefined && data.errcode !== 0) || typeof token !== 'string' || !token ||
      typeof ttl !== 'number' || !Number.isSafeInteger(ttl) || ttl < 1) {
    throw new ValidateException('获取公众号凭据失败');
  }
  await cacheSet(key, token, env, Math.max(60, ttl - 200));
  return token;
}
