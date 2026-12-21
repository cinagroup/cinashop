import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyAgentLevelGift } from '@/services/admin/AdminLegacyAgentLevelGift';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function service(c: Context<AppHonoEnv>) {
  if (['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id', 'x-method-override', 'x-http-method',
    'x-http-method-override'].some(key => c.req.raw.headers.has(key))) throw new ValidateException('不支持代管主体或方法覆盖');
  return new AdminLegacyAgentLevelGift(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY);
}

export async function form(c: Context<AppHonoEnv>) {
  const query = new URL(c.req.url).searchParams;
  if (query.size !== 1 || !query.has('uid')) throw new ValidateException('请指定一位推广员');
  return jsonOk(c, await service(c).form(query.get('uid')));
}

export async function save(c: Context<AppHonoEnv>) {
  return jsonOk(c, await service(c).save(await legacyWriteBody(c.req.raw, 1024)), '赠送成功');
}
