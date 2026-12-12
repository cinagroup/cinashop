import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
import { AdminLegacyDirectoryService } from '@/services/admin/AdminLegacyDirectoryService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function target(c: C, url: URL) {
  const raw = c.req.param('is_way');
  if ((raw !== '0' && raw !== '1' && raw !== '2') || url.pathname !== '/adminapi/file/set/way_data/' + raw
    || /[?#]/u.test(c.req.url) || c.req.raw.headers.has('X-Admin-Revision') || c.req.raw.headers.has('X-Admin-Operation-Id'))
    throw new ValidateException('请仅指定本人的上传方式');
  return Number(raw);
}

export const confirm = privateConfirmedAdminGet('X-Admin-Confirmed', (c, url) => 'upload-way:' + target(c, url));

export async function save(c: C) {
  const service = new AdminLegacyDirectoryService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
  const admin = c.get('adminInfo');
  const data = await service.setUploadWay(target(c, new URL(c.req.url)), admin?.realName || admin?.account || '');
  return jsonOk(c, data, '保存成功');
}
