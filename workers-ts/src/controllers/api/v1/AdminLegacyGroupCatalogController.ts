import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readGroupCatalog } from '@/services/admin/AdminLegacyGroupCatalog';
import { jsonOk } from '@/utils/json';

function read(target: 'list' | 'detail' | 'options') {
  return async (c: Context<AppHonoEnv>) => jsonOk(c, await readGroupCatalog(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, new URL(c.req.url).searchParams, target, c.req.param('id')));
}
export const list = read('list');
export const options = read('options');
export const detail = read('detail');
