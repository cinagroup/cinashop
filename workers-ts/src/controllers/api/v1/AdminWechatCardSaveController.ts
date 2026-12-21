import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readWechatCardForm } from '@/services/admin/AdminWechatCardForm';
import { saveWechatCard, type CardEnv } from '@/services/admin/AdminWechatCardSave';
import { ValidateException } from '@/utils/errors';
import { jsonOk, jsonRaw } from '@/utils/json';

export async function save(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  const env: CardEnv = c.env;
  if (!env.WECHAT_LEGACY_CARD_AUTHORITY) return jsonRaw(c, 501, '旧公众号会员卡写入渠道未启用');
  const request = c.req.raw, headers = request.headers;
  const id = headers.get('idempotency-key');
  if (!id || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id) ||
      headers.get('x-admin-confirmed') !== 'wechat-card-save' || /[?#]/u.test(request.url) ||
      (headers.has('origin') && headers.get('origin') !== new URL(request.url).origin) ||
      (headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin' ||
      (headers.get('sec-fetch-dest') ?? 'empty') !== 'empty' ||
      ['x-admin-id','x-tenant-id','x-store-id','x-division-id','x-user-id','x-supplier-id','x-merchant-id',
        'x-method-override','x-http-method-override','x-original-method','x-http-method',
        'purpose','sec-purpose','x-purpose','x-moz','if-none-match','if-modified-since','range'].some(k => headers.has(k)))
    throw new ValidateException('请确认公众号会员卡保存请求');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const form = await readWechatCardForm(request, c.env.PUBLIC_H5_ORIGIN);
  await saveWechatCard(c.get('container'), actor, env, form, id);
  return jsonOk(c, null, '设置成功');
}
