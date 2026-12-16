import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readGroupHistory, type HistoryDomain } from '@/services/admin/AdminGroupHistory';
import { jsonOk } from '@/utils/json';

function reader(domain: HistoryDomain) {
  return async (c: Context<AppHonoEnv>) => {
    const url = new URL(c.req.url);
    const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
    return jsonOk(c, await readGroupHistory(c.get('container'), actor, domain, url.pathname.endsWith('/header'), url.searchParams, c.env.APP_KEY));
  };
}

export const order = reader('order');
export const poster = reader('poster');
export const seckill = reader('seckill');
export const usermenu = reader('usermenu');