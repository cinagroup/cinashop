import { createHmac } from 'node:crypto';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';

const host = 'uc.qiniuapi.com';
const path = '/v2/bucketInfos';
const contentType = 'application/x-www-form-urlencoded';
const limit = 512 * 1024;
const invalid = () => new Error('qiniu_bucket_list_unavailable');

// Qiniu Go SDK, auth/credentials.go (collectDataV2). Qiniu's URL-safe
// Base64 keeps the trailing padding, unlike Node's base64url encoding.
function signedHeaders(accessKey: string, secretKey: string) {
  const date = new Date().toISOString().replace(/[-:]|\.\d{3}/gu, '');
  const canonical = 'POST ' + path + '\nHost: ' + host + '\nContent-Type: ' + contentType +
    '\nX-Qiniu-Date: ' + date + '\n\n';
  const signature = createHmac('sha1', secretKey).update(canonical).digest('base64')
    .replaceAll('+', '-').replaceAll('/', '_');
  return {
    'Content-Type': contentType, 'X-Qiniu-Date': date, Accept: 'application/json',
    Authorization: 'Qiniu ' + accessKey + ':' + signature,
  };
}

async function readDirectory(response: Response, signal: AbortSignal) {
  const size = response.headers.get('content-length');
  if (signal.aborted || response.status !== 200 || response.redirected || !response.body ||
    (size !== null && (!/^\d+$/u.test(size) || Number(size) > limit)) ||
    ['content-range', 'link', 'x-next-marker', 'x-next-page'].some(name => response.headers.has(name))) {
    void response.body?.cancel().catch(() => {});
    throw invalid();
  }
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  let bytes = 0, text = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (signal.aborted) throw invalid();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) throw invalid();
      text += decoder.decode(chunk.value, { stream: true });
    }
    // Reject duplicate decoded keys, including escaped aliases of name or region.
    return parseLevelActivationJson(text + decoder.decode());
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
  }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}

/** Qiniu Go SDK storagev2/apis/api_get_bucket_infos.go and get_bucket_infos/api.go.
 * Read all regions with one bodyless POST. This API has no pagination fields.
 * Ignore private bucket metadata, and never treat a partial or empty result as
 * evidence that a previously registered space disappeared. */
export async function listQiniuBuckets(accessKey: string, secretKey: string, signal: AbortSignal,
  fetcher: typeof fetch = fetch): Promise<Array<{ name: string; region: string }>> {
  try {
    const keys = [accessKey, secretKey];
    if (signal.aborted || keys.some(key => typeof key !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(key)))
      throw invalid();
    const response = await fetcher('https://' + host + path, {
      method: 'POST', redirect: 'error', headers: signedHeaders(accessKey, secretKey), signal,
    });
    const rows = await readDirectory(response, signal);
    if (!Array.isArray(rows) || !rows.length || rows.length > 1000 || signal.aborted) throw invalid();
    const names = new Set<string>();
    return rows.map(value => {
      const row = object(value), info = object(row.info);
      const { name } = row, { region } = info;
      if (Object.keys(row).length !== 2 || !Object.hasOwn(row, 'name') || !Object.hasOwn(row, 'info') ||
        !Object.hasOwn(info, 'region') || Object.hasOwn(info, 'error') ||
        typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/u.test(name) || names.has(name) ||
        typeof region !== 'string' || region.length > 63 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u.test(region) ||
        keys.some(key => name.includes(key) || region.includes(key))) throw invalid();
      names.add(name);
      return { name, region };
    });
  } catch {
    // Transport exceptions, cancellation reasons and provider errors can all
    // contain authentication headers or account metadata.
    throw invalid();
  }
}
