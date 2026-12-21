import type { Context } from 'hono';
import { boundedMultipartImage } from '@/controllers/system/AttachmentController';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { importAdminImage } from '@/services/admin/AdminAuthorizedImage';
import { prepareAdminImage } from '@/services/admin/AdminImageImport';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function upload(c: Context<AppHonoEnv>) {
  if (c.req.url.includes('?') || ['x-store-id','x-merchant-id','x-tenant-id','x-supplier-id','x-admin-id',
    'x-http-method-override','x-method-override','x-original-method','x-http-method','content-encoding','transfer-encoding']
    .some(name => c.req.raw.headers.has(name))) throw new ValidateException('仅接受平台配置图片表单');
  const { ASSETS_BUCKET, IMAGES, APP_KEY } = c.env;
  const ready = () => {
    if (!ASSETS_BUCKET || !IMAGES || !APP_KEY || ASSETS_BUCKET !== c.env.ASSETS_BUCKET
      || IMAGES !== c.env.IMAGES || APP_KEY !== c.env.APP_KEY)
      throw new ServiceUnavailableException('配置图片存储不可用');
  };
  const result = await importAdminImage(c, 'config', 0, async () => {
    ready();
    const { file } = await boundedMultipartImage(c, true);
    return prepareAdminImage(c.env, new Response(file), 'config');
  }, ready);
  return jsonOk(c, { ...result, canonical_url:result.url }, '上传成功');
}
