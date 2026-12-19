import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { promoterDirectory, publishedPromoterCode, type Report } from '@/services/admin/AdminLegacyPromoterDirectory';
import { jsonOk } from '@/utils/json';

function read(kind: Report) {
  return async (c: Context<AppHonoEnv>) => jsonOk(c, await promoterDirectory(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, kind, new URL(c.req.url).searchParams, c.req.param('id')));
}
export const index = read('index');
export const statistics = read('statistics');
export const stair = read('stair');
export const stairStatistics = read('stairStatistics');
export const spread = read('spread');
export const exportRoster = read('export');
export const orders = read('orders');
export const orderStatistics = read('orderStatistics');

function code(channel: 'h5' | 'official' | 'routine') {
  return async (c: Context<AppHonoEnv>) => jsonOk(c, await publishedPromoterCode(c.get('container'), c.env, {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, channel, new URL(c.req.url).searchParams));
}
export const officialCode = code('official');
export const h5Code = code('h5');
export const routineCode = code('routine');
