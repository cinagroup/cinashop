import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { extractToken } from '@/middleware/auth';
import { createGroupDefinition, groupCreationForm, removeCreatedGroup } from '@/services/admin/AdminLegacyGroupCreation';
import { editGroupMetadata, groupMetadataForm } from '@/services/admin/AdminLegacyGroupMetadata';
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

function definitionSession(c: Context<AppHonoEnv>) {
  if (['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('仅允许操作平台数据组');
  return [c.get('container'), { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 }, c.env.APP_KEY] as const;
}
export async function createForm(c: Context<AppHonoEnv>) {
  return jsonOk(c, await groupCreationForm(...definitionSession(c), new URL(c.req.url).searchParams));
}
export async function create(c: Context<AppHonoEnv>) {
  return jsonOk(c, await createGroupDefinition(...definitionSession(c), await legacyWriteBody(c.req.raw, 4096), extractToken(c) ?? ''));
}

export async function editForm(c: Context<AppHonoEnv>) {
  if (new URL(c.req.url).search) throw new ValidateException('编辑数据组不接受查询参数');
  return jsonOk(c, await groupMetadataForm(...definitionSession(c), Number(c.req.param('id'))));
}

export async function update(c: Context<AppHonoEnv>) {
  return jsonOk(c, await editGroupMetadata(...definitionSession(c), Number(c.req.param('id')), await legacyWriteBody(c.req.raw, 4096)));
}

export async function remove(c: Context<AppHonoEnv>) {
  if (c.req.raw.body || c.req.url.includes('?') || (c.req.header('content-length') ?? '0') !== '0'
    || ['content-encoding','transfer-encoding','x-admin-id','x-http-method-override','x-method-override','x-original-method','x-http-method']
      .some(name => c.req.raw.headers.has(name))) throw new ValidateException('数据组撤销请求无效');
  return jsonOk(c, await removeCreatedGroup(...definitionSession(c), Number(c.req.param('id')),
    c.req.header('idempotency-key'), c.req.header('if-match'), extractToken(c) ?? ''));
}
