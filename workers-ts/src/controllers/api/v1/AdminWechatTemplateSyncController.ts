import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { syncWechatTemplates } from '@/services/admin/AdminWechatTemplateSync';
import type { TemplateChannel } from '@/services/wechat/WechatTemplateDirectory';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function confirm(channel: TemplateChannel): MiddlewareHandler<AppHonoEnv> {
  return async (c, next) => {
    c.header('Cache-Control','private, no-store');
    c.header('Pragma','no-cache');
    c.header('Referrer-Policy','no-referrer');
    const id = c.req.header('Idempotency-Key') ?? '';
    const url = new URL(c.req.url);
    assertConfirmedGet(c.req.raw,'X-Admin-Confirmed',() => 'sync-templates:' + channel + ':' + id);
    if (url.pathname !== '/adminapi/app/' + channel + '/syncSubscribe' || /[?#]/.test(url.href)
      || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)
      || ['x-store-id','x-tenant-id','x-merchant-id','x-supplier-id','x-admin-id','content-encoding',
        'x-method-override','x-http-method-override','x-original-method','x-http-method','range']
        .some(name => c.req.raw.headers.has(name))) throw new ValidateException('模板同步请求无效');
    await next();
  };
}

function sync(channel: TemplateChannel) {
  return async (c: Context<AppHonoEnv>) => {
    const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '',
      expiresAt:c.get('socketTokenExp') ?? 0 };
    return jsonOk(c,await syncWechatTemplates(c.get('container'),actor,c.env,channel,c.req.header('Idempotency-Key')!));
  };
}
export const confirmRoutine = confirm('routine');
export const confirmWechat = confirm('wechat');
export const routine = sync('routine');
export const wechat = sync('wechat');
