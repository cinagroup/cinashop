import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { channelEditInfo } from '@/services/admin/AdminLegacyWechatQrcodeInfoService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function info(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  if (new URL(c.req.url).search) throw new ValidateException('渠道码详情不接受查询参数');
  return jsonOk(c, await channelEditInfo(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.req.param('id')));
}
