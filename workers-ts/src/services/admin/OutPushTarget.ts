import type { Env } from '@/env';
import { parseLevelActivationJson as uniqueJson } from './AdminLevelActivationInput';

export type OutPushEnv = Env & { OUT_PUSH_TARGETS?: string };
export const events = ['user_update_push', 'order_create_push', 'order_pay_push', 'refund_create_push', 'refund_cancel_push'] as const;
export type PushEvent = typeof events[number];
export type PushTarget = {
  id: number; appid: string; client_id: string; client_secret: string; token_url: string;
  callbacks: Partial<Record<PushEvent, string>>;
};

function endpoint(value: unknown) {
  if (typeof value !== 'string' || value.length > 255
    || !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?:\/[A-Za-z0-9_-][A-Za-z0-9._~-]*)+$/u.test(value))
    throw Error();
  const url = new URL(value);
  if (url.href !== value || /\.(?:internal|localhost|local|home|lan|onion|arpa)$/u.test(url.hostname)) throw Error();
  return url.origin;
}

// Only a provisioned secret can nominate an endpoint. Never resolve an address
// from the browser, a legacy out_account column, or a token response.
export function resolveTarget(raw: string | undefined, id: number, appid: string): PushTarget | undefined {
  if (!raw || raw.length > 65536) return;
  try {
    const values = uniqueJson(raw);
    if (!Array.isArray(values) || values.length > 64) return;
    const ids = new Set<number>(), apps = new Set<string>();
    for (const target of values as PushTarget[]) {
      if (Object.keys(target).sort().join() !== 'appid,callbacks,client_id,client_secret,id,token_url'
        || !Number.isInteger(target.id) || target.id < 1 || target.id > 2147483647 || ids.has(target.id)
        || typeof target.appid !== 'string' || !/^[A-Za-z0-9._:-]{3,50}$/u.test(target.appid) || apps.has(target.appid)
        || typeof target.client_id !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/u.test(target.client_id)
        || typeof target.client_secret !== 'string' || !/^[\x21-\x7e]{16,512}$/u.test(target.client_secret)) return;
      ids.add(target.id);
      apps.add(target.appid);
      const origin = endpoint(target.token_url);
      const keys = Object.keys(target.callbacks) as PushEvent[];
      if (!keys.length || keys.some(key => !events.includes(key) || endpoint(target.callbacks[key]) !== origin
        || target.callbacks[key] === target.token_url)) return;
    }
    return values.find(value => value.id === id && value.appid === appid);
  } catch { return; }
}

export async function testTarget(target: PushTarget): Promise<boolean> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    const encode = (value: string) => new URLSearchParams({ a: value }).toString().slice(2);
    const credentials = btoa(encode(target.client_id) + ':' + encode(target.client_secret));
    const response = await fetch(target.token_url, { method: 'POST', redirect: 'manual', signal: abort.signal,
      headers: { Authorization: 'Basic ' + credentials, 'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json', 'Cache-Control': 'no-store' },
      body: 'grant_type=client_credentials' });
    if (response.status !== 200 || response.redirected || !response.body || Number(response.headers.get('content-length')) > 16384
      || !/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(response.headers.get('content-type') ?? '')) {
      void response.body?.cancel().catch(() => undefined);
      return false;
    }
    const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
    let size = 0, json = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if ((size += value.length) > 16384) throw Error();
        json += decoder.decode(value, { stream: true });
      }
    } catch {
      void reader.cancel().catch(() => undefined);
      return false;
    } finally { reader.releaseLock(); }
    const data = uniqueJson(json + decoder.decode()) as Record<string, unknown>;
    return !abort.signal.aborted && !('error' in data) && typeof data.token_type === 'string'
      && data.token_type.toLowerCase() === 'bearer' && typeof data.access_token === 'string'
      && /^[A-Za-z0-9._~+/-]{1,8192}=*$/u.test(data.access_token)
      && data.access_token !== target.client_secret && data.access_token !== credentials
      && (data.expires_in === undefined || typeof data.expires_in === 'number' && Number.isSafeInteger(data.expires_in) && data.expires_in > 0);
  } catch { return false; }
  finally { clearTimeout(timer); }
}
