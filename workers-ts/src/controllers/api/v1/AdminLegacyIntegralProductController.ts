import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { createIntegralProduct, mutateIntegralProduct } from '@/services/admin/AdminLegacyIntegralProductService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function actor(c: C) {
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

async function empty(c: C) {
  const request = c.req.raw;
  if (request.body !== null ? Object.keys(await legacyWriteBody(request, 1024)).length
    : request.headers.has('content-encoding') || request.headers.has('transfer-encoding') ||
      (request.headers.get('content-length') ?? '0') !== '0') throw new ValidateException('操作不接受其他参数');
}

export async function save(c: C) {
  const id = Number(c.req.param('id'));
  if (id === 0) {
    if (c.req.header('X-Admin-Revision') !== undefined) throw new ValidateException('创建时请使用来源版本');
    const body = await legacyWriteBody(c.req.raw, 768000);
    return jsonOk(c, await createIntegralProduct(c.get('container'), actor(c), body), '创建成功');
  }
  const body = await legacyWriteBody(c.req.raw, 4096);
  return jsonOk(c, await mutateIntegralProduct(c.get('container'), actor(c), id, c.req.header('X-Admin-Revision') ?? '',
    { kind: 'update', body }), '更新成功');
}

export async function visibility(c: C) {
  await empty(c);
  return jsonOk(c, await mutateIntegralProduct(c.get('container'), actor(c), Number(c.req.param('id')),
    c.req.header('X-Admin-Revision') ?? '', { kind: 'visibility', status: Number(c.req.param('is_show')) }), '操作成功');
}

export async function remove(c: C) {
  await empty(c);
  return jsonOk(c, await mutateIntegralProduct(c.get('container'), actor(c), Number(c.req.param('id')),
    c.req.header('X-Admin-Revision') ?? '', { kind: 'delete' }), '删除成功');
}
