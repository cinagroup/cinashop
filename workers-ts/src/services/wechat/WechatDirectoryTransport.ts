import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';

// The directory-specific boundary replaces all transport errors before returning to the caller.
const failed = () => Error('invalid_wechat_directory_response');

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw failed();
  return value as Record<string, unknown>;
}

// Token endpoints can also return JSON with a text/plain media type. Parse
// the actual bytes and reject repeated fields before the token can be cached.
export async function readDirectoryEnvelope(response: Response, limit: number) {
  const length = response.headers.get('Content-Length');
  if (!response.body || response.redirected || response.status !== 200 ||
    (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))) {
    void response.body?.cancel().catch(() => undefined);
    throw failed();
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let size = 0, raw = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw failed();
      raw += decoder.decode(value, { stream: true });
    }
    const data = object(parseLevelActivationJson(raw + decoder.decode()));
    if (data.errcode !== undefined && data.errcode !== 0) throw failed();
    return data;
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function directoryTokenTransport(signal: AbortSignal, deadline: number): typeof fetch {
  return async (url, init) => {
    if (signal.aborted || Date.now() >= deadline) throw failed();
    const response = await fetch(url, { method: 'GET', redirect: 'error', signal });
    const data = await readDirectoryEnvelope(response, 32768);
    if (init?.signal?.aborted || signal.aborted || typeof data.access_token !== 'string'
      || !/^[\x21-\x7e]{1,4096}$/.test(data.access_token) || typeof data.expires_in !== 'number'
      || !Number.isInteger(data.expires_in) || data.expires_in <= 0 || data.expires_in > 7200) throw failed();
    return Response.json(data);
  };
}
