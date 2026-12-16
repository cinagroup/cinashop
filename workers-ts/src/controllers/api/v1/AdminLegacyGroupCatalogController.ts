import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { createGroupDefinition, groupCreationForm } from '@/services/admin/AdminLegacyGroupCreation';
import { ValidateException } from '@/utils/errors';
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

function creationSession(c: Context<AppHonoEnv>) {
  if (['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('只允许创建平台运营图片组');
  return [c.get('container'), { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 }, c.env.APP_KEY] as const;
}
export async function createForm(c: Context<AppHonoEnv>) {
  return jsonOk(c, await groupCreationForm(...creationSession(c), new URL(c.req.url).searchParams));
}
export async function create(c: Context<AppHonoEnv>) {
  return jsonOk(c, await createGroupDefinition(...creationSession(c), await legacyWriteBody(c.req.raw, 4096)));
}
