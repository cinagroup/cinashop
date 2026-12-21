import type { Env } from '@/env';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { ServiceUnavailableException } from '@/utils/errors';

type CityCacheEnv = Env & {
  CITY_CACHE_NAMESPACE?: string;
  CITY_CACHE_ZONE_ID?: string;
  CITY_CACHE_PURGE_TOKEN?: string;
};

// Stable per deployment. The address picker serves the same city_area tree
// at every pid. The system_city shipping tree must not use this tag.
export function cityAreaTag(env: CityCacheEnv) {
  const scope = env.CITY_CACHE_NAMESPACE;
  return typeof scope === 'string' && /^[a-z0-9][a-z0-9-]{0,47}$/.test(scope)
    ? 'cinashop-city-area-v1-' + scope : null;
}

async function accepted(response: Response) {
  if (response.status !== 200 || response.redirected || !response.body ||
    !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel();
    return false;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let size = 0, raw = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.byteLength) > 8192) return false;
      raw += decoder.decode(value, { stream: true });
    }
    const result = parseLevelActivationJson(raw + decoder.decode()) as {
      success?: unknown; errors?: unknown; result?: { id?: unknown };
    };
    return result?.success === true && Array.isArray(result.errors) && result.errors.length === 0
      && typeof result.result?.id === 'string' && /^[a-f0-9]{32}$/.test(result.result.id);
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

// The only outbound operation is purge-by-tag in the configured zone.
// The provider acknowledges acceptance, not a number of removed objects.
export function prepareCityAreaPurge(env: CityCacheEnv) {
  const tag = cityAreaTag(env), zone = env.CITY_CACHE_ZONE_ID, token = env.CITY_CACHE_PURGE_TOKEN;
  if (!tag || typeof zone !== 'string' || !/^[a-f0-9]{32}$/.test(zone) || typeof token !== 'string'
    || !/^[A-Za-z0-9_-]{32,256}$/.test(token))
    throw new ServiceUnavailableException('地区缓存清理未配置');
  return {
    scope: zone + ':' + tag,
    async send(signal: AbortSignal) {
      const response = await fetch('https://api.cloudflare.com/client/v4/zones/' + zone + '/purge_cache', {
        method: 'POST', redirect: 'error', signal,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: [tag] }),
      });
      return accepted(response);
    },
  };
}
