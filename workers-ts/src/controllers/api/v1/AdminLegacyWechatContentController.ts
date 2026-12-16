import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyWechatContentService } from '@/services/admin/AdminLegacyWechatContentService';
import { readLegacyMemberCards } from '@/services/admin/AdminLegacyWechatMemberCardRead';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
function service(c: C) {
  return new AdminLegacyWechatContentService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
}
function empty(c: C) {
  const request = c.req.raw, length = request.headers.get('content-length');
  if (request.body !== null || request.headers.has('transfer-encoding') || (length !== null && length !== '0'))
    throw new ValidateException('操作不接受正文');
}

export async function cards(c: C) {
  if (new URL(c.req.url).search || ['x-store-id', 'x-supplier-id', 'x-merchant-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('公众号会员卡不接受查询参数或租户选择');
  return jsonOk(c, await readLegacyMemberCards(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }));
}

export async function newsList(c: C) {
  return jsonOk(c, await service(c).newsList(new URL(c.req.url).searchParams));
}
export async function newsDetail(c: C) {
  return jsonOk(c, await service(c).newsDetail(c.req.param('id'), new URL(c.req.url).searchParams));
}
export async function saveNews(c: C) {
  return jsonOk(c, await service(c).saveNews(await legacyWriteBody(c.req.raw, 512 * 1024)), '保存成功');
}
export async function deleteNews(c: C) {
  empty(c);
  await service(c).deleteNews(c.req.param('id'));
  return jsonOk(c, null, '删除成功');
}
export async function saveReply(c: C) {
  return jsonOk(c, await service(c).saveReply(c.req.param('id'), await legacyWriteBody(c.req.raw, 512 * 1024)), '保存成功');
}
export async function deleteReply(c: C) {
  empty(c);
  await service(c).deleteReply(c.req.param('id'));
  return jsonOk(c, null, '删除成功');
}
export async function setReplyStatus(c: C) {
  empty(c);
  await service(c).setReplyStatus(c.req.param('id'), c.req.param('status'));
  return jsonOk(c, null, '设置成功');
}
