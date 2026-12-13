import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readShortVideo, type VideoReport } from '@/services/admin/AdminLegacyShortVideoRead';
import { removeVideoComment } from '@/services/admin/AdminLegacyVideoModeration';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
import { curateVideo, type VideoSwitch } from '@/services/admin/AdminLegacyShortVideoCuration';
import { ValidateException } from '@/utils/errors';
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

function videoSwitch(kind: VideoSwitch) {
  const gate = privateConfirmedAdminGet('X-Confirm-Marketing-Status', (c, url) => {
    const id = c.req.param('id'), value = c.req.param(kind);
    if (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647 || (value !== '0' && value !== '1')
      || url.search || url.pathname !== '/adminapi/marketing/video/set_' + kind + '/' + id + '/' + value
      || c.req.header('X-Admin-Operation-Id') !== undefined) throw new ValidateException('短视频操作路径或参数无效');
    return 'video_' + kind + ':' + id + ':' + value;
  });
  const apply = async (c: Context<AppHonoEnv>) => {
    c.header('Referrer-Policy', 'no-referrer');
    return jsonOk(c, await curateVideo(c.get('container'), {
      id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
    }, c.env.APP_KEY, kind, Number(c.req.param('id')), Number(c.req.param(kind)), c.req.header('X-Admin-Revision')));
  };
  return { gate, apply };
}

export const { gate: confirmRecommendation, apply: recommend } = videoSwitch('recommend');
export const { gate: confirmVisibility, apply: status } = videoSwitch('status');

export async function deleteComment(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  const body = await legacyWriteBody(c.req.raw, 512);
  return jsonOk(c, await removeVideoComment(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY, Number(c.req.param('id')), body));
}
