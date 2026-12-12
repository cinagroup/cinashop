import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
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

export const privateStatus = privateConfirmedAdminGet('X-Confirm-System-Form-Status', (c, url) => {
  const id = c.req.param('id'), status = c.req.param('is_show');
  if (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647
    || (status !== '0' && status !== '1') || c.req.url.includes('?') || c.req.url.includes('#')
    || url.pathname !== '/adminapi/system/form/set_show/' + id + '/' + status)
    throw new ValidateException('系统表单状态路径或参数无效');
  if (c.req.header('X-Admin-Revision') !== undefined || c.req.header('X-Admin-Operation-Id') !== undefined)
    throw new ValidateException('表单状态不支持操作标识或版本');
  return id + ':' + status;
});

async function write(c: C, action: 'save' | 'rename' | 'delete' | 'status') {
  const admin = c.get('adminInfo'), id = Number(c.req.param('id'));
  if (!admin) throw new ValidateException('管理员身份不存在');
  if (action === 'delete' && c.req.raw.body !== null) throw new ValidateException('删除操作不接受请求体');
  const body = action === 'delete' || action === 'status' ? undefined
    : systemFormInput(await legacyWriteBody(c.req.raw, action === 'save' ? 1_100_000 : 4_096), action === 'rename');
  const audit = { id: admin.id, name: admin.realName || admin.account,
    method: c.req.method, ip: c.req.header('CF-Connecting-IP') ?? '' };
  const result = await withAdminAuthorityWriteTx(c.get('container'), actor(c), 'config.manage', async tx => {
    const service = new SystemMetadataService(createContainerFromDb(tx));
    if (action === 'save') return service.saveForm(id, body, audit);
    if (action === 'rename') await service.renameForm(id, body, audit);
    else if (action === 'status') await service.setFormStatus(id, c.req.param('is_show'), audit);
    else await service.deleteForm(id, audit);
    return null;
  });
  return jsonOk(c, result, { save: '保存成功', rename: '修改成功', delete: '删除成功', status: '设置成功' }[action]);
}
export const save = (c: C) => write(c, 'save');
export const rename = (c: C) => write(c, 'rename');
export const remove = (c: C) => write(c, 'delete');
export const status = (c: C) => write(c, 'status');

export async function data(c: C) {
  const query = new URL(c.req.url).searchParams;
  return jsonOk(c, await legacyFormData(c.get('container'), actor(c), Number(c.req.param('id')), query));
}
