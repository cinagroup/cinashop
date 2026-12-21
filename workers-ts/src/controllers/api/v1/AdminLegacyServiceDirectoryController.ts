import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyServiceDirectory } from '@/services/admin/AdminLegacyServiceDirectory';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function service(c: Context<AppHonoEnv>) {
  return new AdminLegacyServiceDirectory(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY);
}

export async function list(c: Context<AppHonoEnv>) {
  return jsonOk(c, await service(c).page(new URL(c.req.url).searchParams, false));
}

function assertPlatform(c: Context<AppHonoEnv>) {
  if (['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id', 'x-http-method',
    'x-http-method-override', 'x-method-override'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('客服账号不能覆盖主体或方法');
}

export async function add(c: Context<AppHonoEnv>) {
  assertPlatform(c);
  const params = new URL(c.req.url).searchParams;
  if (params.size && (params.size !== 1 || !params.has('uid'))) throw new ValidateException('请选择唯一的候选用户');
  return jsonOk(c, await service(c).addForm(params.get('uid')));
}

export async function create(c: Context<AppHonoEnv>) {
  assertPlatform(c);
  return jsonOk(c, await service(c).create(await legacyWriteBody(c.req.raw, 2048)), '添加成功');
}

export async function candidates(c: Context<AppHonoEnv>) {
  return jsonOk(c, await service(c).page(new URL(c.req.url).searchParams, true));
}

export async function edit(c: Context<AppHonoEnv>) {
  if (new URL(c.req.url).search === '?action=delete') return jsonOk(c, await service(c).deleteForm(c.req.param('id')));
  if (new URL(c.req.url).search) throw new ValidateException('客服编辑表单不接受查询参数');
  return jsonOk(c, await service(c).form(c.req.param('id')));
}

export async function update(c: Context<AppHonoEnv>) {
  await service(c).update(c.req.param('id'), await legacyWriteBody(c.req.raw, 1024));
  return jsonOk(c, null, '修改成功');
}

function versionHeader(c: Context<AppHonoEnv>) {
  const { headers, body } = c.req.raw;
  const version = /^"([0-9a-f]{64})"$/u.exec(headers.get('if-match') ?? '');
  if (!version || body !== null
    || (headers.has('content-length') && headers.get('content-length') !== '0')
    || ['content-encoding', 'transfer-encoding', 'x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id',
      'x-http-method', 'x-http-method-override', 'x-method-override'].some(k => headers.has(k)))
    throw new ValidateException('请使用客服账号操作版本，不接受正文或范围覆盖');
  return version[1];
}

export async function remove(c: Context<AppHonoEnv>) {
  await service(c).remove(c.req.param('id'), versionHeader(c));
  return jsonOk(c, null, '删除成功');
}

export async function disable(c: Context<AppHonoEnv>) {
  if (c.req.param('status') !== '0') throw new ValidateException('仅支持按版本停用离线平台客服账号');
  await service(c).disable(c.req.param('id'), versionHeader(c));
  return jsonOk(c, null, '停用成功');
}
