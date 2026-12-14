import type { Context, MiddlewareHandler } from 'hono';
import { SystemConfigDao } from '@/dao/system/SystemConfigDao';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { supplierReadSnapshot } from '@/services/supplier/SupplierReadSupport';
import { assertSupplierVideoAuthority } from '@/services/supplier/SupplierVideoAuthority';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';

export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  await next();
};

// Plain display strings only. Never issue attachment signatures or forward a
// configured query token, account URL, executable scheme or private asset path.
function displayUrl(value: string | undefined, image: boolean) {
  const text = normalizeConfigScalar(value);
  if (!text || text.length > 2048 || /[\p{Cc}\s\\?#<>%"']/u.test(text)) return '';
  const restricted = /^\/(?:api|adminapi|supplierapi|kefuapi|attachments|private|r2|storage)(?:\/|$)/iu;
  if (image && /^\/(?!\/)/u.test(text)) {
    const url = new URL(text, 'https://platform.invalid');
    return url.pathname === text && !restricted.test(url.pathname) ? text : '';
  }
  try {
    const url = new URL(text);
    if (!/^https:\/\/[^/@]+(?:\/|$)/u.test(text) || url.username || url.password || restricted.test(url.pathname)
      || url.port || !url.hostname.includes('.') || /(?:^|\.)(?:internal|local|localhost|r2\.cloudflarestorage\.com)\.?$/iu.test(url.hostname)
      || /(?:\d+\.){3}\d+$/u.test(url.hostname)) return '';
    return image ? url.href : url.pathname === '/' ? url.origin : '';
  } catch { return ''; }
}

export async function read(c: Context<AppHonoEnv>) {
  const request = c.req.raw, url = new URL(request.url);
  if (url.pathname !== '/supplierapi/copyright' || url.search || !['GET', 'HEAD'].includes(request.method)
    || request.body !== null || !['0', null].includes(request.headers.get('content-length'))
    || ['transfer-encoding', 'x-store-id', 'x-merchant-id', 'x-supplier-id'].some(key => request.headers.has(key)))
    throw new ValidateException('版权展示不接受请求参数');
  const supplierId = c.get('supplierId'), actor = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || actor.id !== c.get('supplierAdminId'))
    throw new AuthException('供应商身份已变化', ApiErrorCode.ERR_BANNED);
  const viewer = { ...actor, supplierId };
  const data = await supplierReadSnapshot(c.get('container'), async db => {
    await assertSupplierVideoAuthority(db, viewer, null);
    const values = await new SystemConfigDao(db).getValues(['copyright_context', 'copyright_image', 'image_site_url'], 0);
    const text = normalizeConfigScalar(values.copyright_context);
    const result = {
      copyright_context: text.length <= 512 && !/[\p{Cc}<>]|^(?:\{|\[)/u.test(text) ? text : '',
      copyright_image: displayUrl(values.copyright_image, true),
      image_site_url: displayUrl(values.image_site_url, false),
    };
    await assertSupplierVideoAuthority(db, viewer, null);
    return result;
  });
  return jsonOk(c, data);
}
