import type { Context } from 'hono';
import { jsonOk } from '@/utils/json';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { importAdminImage } from '@/services/admin/AdminAuthorizedImage';
import { prepareAdminImage } from '@/services/admin/AdminImageImport';
import { followImportedImageUrl } from '@/services/wechat/WechatFollowPosterService';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';

const bad = () => new ValidateException('请指定允许的 HTTPS 图片地址和平台图片分类');
const unavailable = () => new ServiceUnavailableException('网络图片导入暂不可用');

// Reuse the strict CDN raster-path policy, but never the follow-code trust
// list or the default storefront origin. Only explicitly commissioned public
// image hosts are acceptable. Do not normalize path traversal or credentials.
function target(value: unknown, env: Env & { ADMIN_IMAGE_IMPORT_ORIGINS?: string }) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\/[a-z0-9.-]+\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:jpe?g|png|webp)$/u.test(value)) throw bad();
  if (!env.ADMIN_IMAGE_IMPORT_ORIGINS?.trim() || !env.IMAGES || !env.ASSETS_BUCKET || !env.APP_KEY) throw unavailable();
  try {
    if (value === followImportedImageUrl(value, { WECHAT_FOLLOW_IMAGE_ORIGINS: env.ADMIN_IMAGE_IMPORT_ORIGINS })) return value;
  } catch (error) { if (error instanceof ServiceUnavailableException) throw unavailable(); }
  throw bad();
}

async function download(env: Env, url: string) {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { abort.abort(); reject(unavailable()); }, 15000);
  });
  try {
    const task = async () => {
      // Worker fetch has no cookie jar. Start with a fresh URL and an exact
      // header list. Explicitly omit credentials on Fetch implementations with a jar.
      const options = { signal: abort.signal, redirect: 'manual', credentials: 'omit',
        headers: { Accept: 'image/png, image/jpeg, image/webp', 'Accept-Encoding': 'identity' } } as const;
      const response = await fetch(url, options);
      const mime = url.endsWith('.png') ? 'image/png' : url.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
      if (abort.signal.aborted || response.status !== 200 || response.redirected || response.url && response.url !== url
        || response.headers.get('content-type') !== mime || response.headers.has('content-encoding')) {
        void response.body?.cancel().catch(() => {});
        throw unavailable();
      }
      return prepareAdminImage(env, response, 'online');
    };
    return await Promise.race([task(), deadline]);
  } catch (error) {
    if (error instanceof ValidateException) throw error;
    throw unavailable();
  } finally { clearTimeout(timer); }
}

export async function upload(c: Context<AppHonoEnv>) {
  const req = c.req.raw;
  if (['x-http-method-override', 'x-method-override', 'x-original-method', 'x-http-method',
    'x-store-id', 'x-tenant-id', 'x-merchant-id', 'x-supplier-id'].some(key => req.headers.has(key))) throw bad();
  const body = await legacyWriteBody(req, 4096);
  const pid = Object.hasOwn(body, 'pid') ? body.pid : 0;
  if (Object.keys(body).some(key => key !== 'pid' && key !== 'url')
    || typeof pid !== 'number' || !Number.isInteger(pid) || pid < 0 || pid > 2147483647) throw bad();
  let url: string;
  const result = await importAdminImage(c, 'online', pid, async () => {
    url = target(body.url, c.env);
    return download(c.env, url);
  }, () => {
    if (target(body.url, c.env) !== url) throw unavailable();
  });
  return jsonOk(c, result);
}
