import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { ServiceUnavailableException } from '@/utils/errors';
import { dadaApiSignature } from './DadaCityDeliveryProvider';
import type { DadaCityCredentials } from './CityDeliverySettingsResolver';

const unavailable = () => new ServiceUnavailableException('达达取消原因目录暂不可用');
const limit = 32768;

// The directory has no business parameters. In particular, the signed body
// must be the empty string, without JSON quotes, order IDs or customer data.
export async function dadaCancellationReasons({ appKey, appSecret, sourceId }: Omit<DadaCityCredentials, 'clientId'>) {
  try {
    const fields = { app_key: appKey, source_id: sourceId, timestamp: Math.floor(Date.now() / 1000),
      format: 'json', v: '1.0', body: '' };
    const response = await fetch('https://newopen.imdada.cn/api/order/cancel/reasons', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...fields, signature: dadaApiSignature(fields, appSecret) }),
    });
    if (!response.ok || response.redirected || !response.body || Number(response.headers.get('content-length')) > limit)
      throw unavailable();
    const reader = response.body.getReader(), decoder = new TextDecoder('utf8', { fatal: true, ignoreBOM: true });
    let text = '', bytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if ((bytes += value.byteLength) > limit) throw unavailable();
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } finally { await reader.cancel().catch(() => {}); }
    const body = parseLevelActivationJson(text) as Record<string, unknown>;
    if (body.status !== 'success' || ![0, '0'].includes(body.code as number | string) ||
      (body.errorCode != null && String(body.errorCode) !== '0') ||
      !Array.isArray(body.result) || !body.result.length || body.result.length > 100) throw unavailable();
    const ids = new Set<number>();
    return body.result.map(({ id, reason }: { id: number; reason: string }) => {
      if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647 || ids.has(id) ||
        typeof reason !== 'string' || !reason.trim() || reason.trim() !== reason || [...reason].length > 120 ||
        /[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(reason) || reason === sourceId || [appKey, appSecret].some(value => reason.includes(value))) throw unavailable();
      ids.add(id);
      return { id, reason };
    });
  } catch { throw unavailable(); }
}
