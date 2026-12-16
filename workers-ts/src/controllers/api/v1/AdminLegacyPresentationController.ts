import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { pcLogo, thumbnails } from '@/services/admin/AdminLegacyPresentationSettings';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function actor(c: Context<AppHonoEnv>) {
  if (new URL(c.req.url).search) throw new ValidateException('图片配置不接受查询参数');
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

export async function logo(c: Context<AppHonoEnv>) {
  if (c.req.param('name') !== 'pc_logo') throw new NotFoundException('未知的商城标志配置');
  return jsonOk(c, await pcLogo(c.get('container'), actor(c), c.env.APP_KEY));
}

export async function image(c: Context<AppHonoEnv>) {
  return jsonOk(c, await thumbnails(c.get('container'), actor(c)));
}
