import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { adminDiseDeletionProtectionReason } from './AdminCrudController';
import { diyNewcomers, diyPages, diyTargets, type Selector } from '@/services/admin/AdminLegacyDiySelector';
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
