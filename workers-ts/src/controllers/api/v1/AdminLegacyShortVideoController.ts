import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readShortVideo, type VideoReport } from '@/services/admin/AdminLegacyShortVideoRead';
import { previewVideoReview, approveVideo } from '@/services/admin/AdminLegacyVideoReview';
import { AdminLegacyVideoComment } from '@/services/admin/AdminLegacyVideoComment';
import { removeVideoComment } from '@/services/admin/AdminLegacyVideoModeration';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
import { curateVideo, removeVideo, saveVideo, type VideoSwitch } from '@/services/admin/AdminLegacyShortVideoCuration';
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
const ordinaryInfo = report('info');

function reviewContext(c: Context<AppHonoEnv>, raw = c.req.param('id')) {
  if (!raw || !/^[1-9][0-9]{0,9}$/u.test(raw) || Number(raw) > 2147483647 ||
    ['x-tenant-id', 'x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-admin-operation-id',
      'x-method-override', 'x-http-method-override', 'x-http-method'].some(k => c.req.raw.headers.has(k)))
    throw new ValidateException('短视频审核范围无效');
  c.header('Referrer-Policy', 'no-referrer');
  return { id: Number(raw), actor: { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 } };
}
export async function info(c: Context<AppHonoEnv>) {
  if (new URL(c.req.url).search !== '?review=1') return ordinaryInfo(c);
  const { id, actor } = reviewContext(c);
  return jsonOk(c, await previewVideoReview(c.get('container'), actor, c.env.APP_KEY, id));
}

export const confirmReview = privateConfirmedAdminGet('X-Confirm-Marketing-Status', (c, url) => {
  const { id } = reviewContext(c);
  if (url.search || url.pathname !== '/adminapi/marketing/video/verify/' + id + '/1' || c.req.param('verify') !== '1')
    throw new ValidateException('仅支持按版本通过平台短视频审核');
  return 'video_verify:' + id + ':1';
});

export async function approve(c: Context<AppHonoEnv>) {
  const { id, actor } = reviewContext(c);
  return jsonOk(c, await approveVideo(c.get('container'), actor, c.env.APP_KEY, id, c.req.header('X-Admin-Revision')));
}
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

export const confirmTakeDown = privateConfirmedAdminGet('X-Confirm-Marketing-Status', (c, url) => {
  const id = c.req.param('id');
  if (!id || !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647 || url.search
    || url.pathname !== '/adminapi/marketing/video/take_down/' + id || c.req.header('X-Admin-Operation-Id') !== undefined)
    throw new ValidateException('强制下架路径或参数无效');
  return 'video_take_down:' + id;
});

function removal(c: Context<AppHonoEnv>, deletion: boolean, revision: unknown) {
  c.header('Referrer-Policy', 'no-referrer');
  if (['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('只支持平台短视频');
  return removeVideo(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY, Number(c.req.param('id')), deletion, revision);
}
export async function takeDown(c: Context<AppHonoEnv>) {
  return jsonOk(c, await removal(c, false, c.req.header('X-Admin-Revision')));
}
export async function deleteVideo(c: Context<AppHonoEnv>) {
  const body = await legacyWriteBody(c.req.raw, 512);
  if (Object.keys(body).length !== 1 || c.req.header('X-Admin-Revision') !== undefined)
    throw new ValidateException('删除短视频只接受正文版本');
  return jsonOk(c, await removal(c, true, body.revision));
}

export async function save(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  if (['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-revision'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('只支持平台短视频和正文版本');
  return jsonOk(c, await saveVideo(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY, Number(c.req.param('id')), await legacyWriteBody(c.req.raw, 8192)));
}

function publication(c: Context<AppHonoEnv>, target: string | undefined) {
  if (new URL(c.req.url).search || c.req.header('x-admin-revision') !== undefined)
    throw new ValidateException('不接受查询和版本覆盖');
  const { id, actor } = reviewContext(c, target);
  return { id, service: new AdminLegacyVideoComment(c.get('container'), actor, c.env.APP_KEY) };
}

export async function currentReply(c: Context<AppHonoEnv>) {
  const { id, service } = publication(c, c.req.param('id'));
  return jsonOk(c, await service.preview(id, false));
}
export async function publishReply(c: Context<AppHonoEnv>) {
  const { id, service } = publication(c, c.req.param('id'));
  return jsonOk(c, await service.publish(id, await legacyWriteBody(c.req.raw, 4096)));
}
export async function sampleForm(c: Context<AppHonoEnv>) {
  const { id, service } = publication(c, c.req.param('video_id'));
  return jsonOk(c, await service.preview(id, true));
}
export async function publishSample(c: Context<AppHonoEnv>) {
  const body = await legacyWriteBody(c.req.raw, 4096);
  const { service } = publication(c, typeof body.video_id === 'number' ? String(body.video_id) : '');
  return jsonOk(c, await service.publish(0, body));
}
