import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readShortVideo, type VideoReport } from '@/services/admin/AdminLegacyShortVideoRead';
import { jsonOk } from '@/utils/json';

function report(kind: VideoReport) {
  return async (c: Context<AppHonoEnv>) => {
    c.header('Referrer-Policy', 'no-referrer');
    return jsonOk(c, await readShortVideo(c.get('container'), {
      id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
    }, c.env.APP_KEY, kind, new URL(c.req.url).searchParams, c.req.param('id')));
  };
}

export const list = report('list');
export const info = report('info');
export const comments = report('comments');
export const replies = report('replies');
