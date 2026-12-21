import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { adminDiseDeletionProtectionReason } from './AdminCrudController';
import { diyNewcomers, diyPages, diyTargets, type Selector } from '@/services/admin/AdminLegacyDiySelector';
import { diyDraft } from '@/services/admin/AdminLegacyDiyDraft';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
const actor = (c: C) => ({
  id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
});
function selector(kind: Selector) {
  return async (c: C) => jsonOk(c, await diyTargets(c.get('container'), actor(c), c.env.APP_KEY, kind, new URL(c.req.url).searchParams));
}
export const categories = selector('categories');
export const products = selector('products');
export const byCategory = selector('byCategory');

export async function recommendations(c: C) {
  const type = c.req.param('type');
  if (!type || !/^[1-5]$/u.test(type) || ['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id']
    .some(key => c.req.raw.headers.has(key))) throw new ValidateException('推荐类型或主体无效');
  return jsonOk(c, await diyTargets(c.get('container'), actor(c), c.env.APP_KEY,
    'products', new URL(c.req.url).searchParams, type));
}

export async function pages(c: C) {
  const rows = await diyPages(c.get('container'), actor(c), new URL(c.req.url).searchParams);
  return jsonOk(c, rows.map(row => {
    const reason = adminDiseDeletionProtectionReason(row);
    return { id: row.id, name: row.name, title: row.title, status: row.status, type: row.type,
      template_name: row.templateName, is_diy: row.isDiy, version: row.version, add_time: row.addTime,
      update_time: row.updateTime, delete_protected: reason !== null, delete_protection_reason: reason ?? '' };
  }));
}

export async function newcomers(c: C) {
  return jsonOk(c, await diyNewcomers(c.get('container'), actor(c), c.env.APP_KEY, new URL(c.req.url).searchParams));
}

export async function draft(c: C) {
  if (new URL(c.req.url).search || ['x-store-id', 'x-merchant-id', 'x-supplier-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('装修草稿不接受查询参数或主体覆盖');
  const result = await diyDraft(c.get('container'), actor(c), Number(c.req.param('id')));
  const reason = adminDiseDeletionProtectionReason({ id: result.id, type: result.type, status: result.status,
    isDiy: result.is_diy, templateName: result.template_name });
  return jsonOk(c, { ...result, delete_protected: reason !== null, delete_protection_reason: reason ?? '' });
}
