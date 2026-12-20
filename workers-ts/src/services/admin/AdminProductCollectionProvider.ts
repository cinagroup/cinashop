import { parseLevelActivationJson as uniqueJson } from './AdminLevelActivationInput';
import type { Env } from '@/env';
import { ApiException, ServiceUnavailableException } from '@/utils/errors';
import { collectionPreview } from '../../../../view/common/productCollection';

type CopyEnv = Env & { CRMEB_ONEPASS_COPY_ACCESS_KEY?: string; CRMEB_ONEPASS_COPY_SECRET_KEY?: string };
const base = 'https://api.crmeb.net/api/v2/';
const failure = () => new ApiException('商品采集未取得有效结果，请核对一号通采集记录，勿重复提交', 502);
type Data = Record<string,unknown>;
function object(value: unknown): Data {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw failure();
  return value as Data;
}
export function collectionCredentials(env: CopyEnv) {
  const key = env.CRMEB_ONEPASS_COPY_ACCESS_KEY, secret = env.CRMEB_ONEPASS_COPY_SECRET_KEY;
  if (typeof key !== 'string' || !/^[!-~]{8,256}$/u.test(key) || typeof secret !== 'string' || !/^[!-~]{8,512}$/u.test(secret))
    throw new ServiceUnavailableException('未配置一号通商品采集应用');
  return { key, secret };
}

async function post(path: 'user/login'|'copy/goods', body: FormData|string, token?: string) {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), path === 'user/login' ? 5000 : 15000);
  const max = path === 'user/login' ? 16384 : 1048576;
  try {
    const response = await fetch(base + path, { method:'POST', redirect:'manual', signal:abort.signal, body,
      headers:token ? { Authorization:'Bearer-' + token, 'Content-Type':'application/json' } : {} });
    if (!response.ok || response.redirected || !response.body || Number(response.headers.get('content-length')) > max) {
      void response.body?.cancel().catch(() => undefined);
      throw failure();
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8',{ fatal:true, ignoreBOM:false });
    let bytes = 0, raw = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > max) throw failure();
        raw += decoder.decode(value, { stream:true });
      }
    } catch {
      void reader.cancel().catch(() => undefined);
      throw failure();
    } finally { reader.releaseLock(); }
    const envelope = object(uniqueJson(raw + decoder.decode()));
    if (envelope.status !== 200) throw failure();
    return envelope.data;
  } catch { throw failure(); }
  finally { clearTimeout(timeout); }
}

export async function onePassCollector({ key, secret }: ReturnType<typeof collectionCredentials>) {
  const form = new FormData();
  form.set('access_key',key);
  form.set('secret_key',secret);
  const token = object(await post('user/login',form)).access_token;
  if (typeof token !== 'string' || !/^[!-~]{8,2048}$/u.test(token)) throw failure();
  return async (url: string) => {
    try {
      const result = await post('copy/goods',JSON.stringify({ url }),token);
      const item = object(Array.isArray(result) && result.length === 1 ? result[0] : result);
      for (const source of [item.soure_link,item.source_link]) if (source != null && source !== '' && source !== url) throw failure();
      const preview = collectionPreview(item,'provider');
      const serialized = JSON.stringify(preview);
      if ([key,secret,token].some(v => serialized.includes(JSON.stringify(v).slice(1,-1)))) throw failure();
      return preview;
    } catch { throw failure(); }
  };
}
