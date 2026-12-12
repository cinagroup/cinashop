import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { withAdminAuthorityWriteTx } from '@/services/admin/AdminAuthorityWriteService';
import { legacyFormData } from '@/services/admin/AdminLegacySystemFormData';
import { systemFormInput } from '@/services/admin/AdminLegacySystemFormInput';
import { SystemMetadataService } from '@/services/system/SystemMetadataService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
function actor(c: C) {
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

async function write(c: C, action: 'save' | 'rename' | 'delete') {
  const admin = c.get('adminInfo'), id = Number(c.req.param('id'));
  if (!admin) throw new ValidateException('管理员身份不存在');
  if (action === 'delete' && c.req.raw.body !== null) throw new ValidateException('删除操作不接受请求体');
  const body = action === 'delete' ? undefined
    : systemFormInput(await legacyWriteBody(c.req.raw, action === 'save' ? 1_100_000 : 4_096), action === 'rename');
  const audit = { id: admin.id, name: admin.realName || admin.account,
    method: c.req.method, ip: c.req.header('CF-Connecting-IP') ?? '' };
  const result = await withAdminAuthorityWriteTx(c.get('container'), actor(c), 'config.manage', async tx => {
    const service = new SystemMetadataService(createContainerFromDb(tx));
    if (action === 'save') return service.saveForm(id, body, audit);
    if (action === 'rename') await service.renameForm(id, body, audit);
    else await service.deleteForm(id, audit);
    return null;
  });
  return jsonOk(c, result, action === 'save' ? '保存成功' : action === 'rename' ? '修改成功' : '删除成功');
}
export const save = (c: C) => write(c, 'save');
export const rename = (c: C) => write(c, 'rename');
export const remove = (c: C) => write(c, 'delete');

export async function data(c: C) {
  const query = new URL(c.req.url).searchParams;
  return jsonOk(c, await legacyFormData(c.get('container'), actor(c), Number(c.req.param('id')), query));
}
