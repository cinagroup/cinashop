import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { saveChannelText } from '@/services/admin/AdminLegacyWechatQrcodeText';
import { channelEditInfo } from '@/services/admin/AdminLegacyWechatQrcodeInfoService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
function actor(c: C) {
  if (new URL(c.req.url).search || ['x-merchant-id', 'x-supplier-id', 'x-store-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('渠道码编辑不接受查询或租户参数');
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

export async function info(c: C) {
  return jsonOk(c, await channelEditInfo(c.get('container'), actor(c), c.req.param('id'), c.env.APP_KEY));
}

export async function save(c: C) {
  const result = await saveChannelText(c.get('container'), actor(c), c.req.param('id'),
    await legacyWriteBody(c.req.raw, 32768), c.env.APP_KEY);
  return jsonOk(c, result, '渠道码文字保存成功');
}
