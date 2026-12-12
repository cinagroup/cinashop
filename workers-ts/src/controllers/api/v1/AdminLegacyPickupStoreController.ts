import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminStoreAuthorService } from '@/services/admin/AdminStoreAuthorService';
import { HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
function context(c: C) {
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  return { actor, service: new AdminStoreAuthorService(c.get('container'), c.env), query: new URL(c.req.url).searchParams };
}

export async function list(c: C) {
  const { actor, service, query } = context(c);
  // The merchant search supports SQL wildcards. Do not accept arbitrary
  // wildcard patterns in the historical keyword box.
  if (/[%_]/u.test(query.get('keywords') ?? query.get('keyword') ?? ''))
    throw new ValidateException('提货点关键词不支持通配符');
  return jsonOk(c, await service.legacyList(query, actor, true));
}
export async function detail(c: C) {
  const { actor, service, query } = context(c);
  return jsonOk(c, await service.detail(c.req.param('id'), query, actor, true));
}

async function write(c: C, action: 'save' | 'show' | 'recycle') {
  const { actor, service, query } = context(c);
  const request = c.req.raw, id = Number(c.req.param('id'));
  const revision = request.headers.get('X-Store-Revision') ?? '';
  const operationId = request.headers.get('Idempotency-Key') ?? '';
  if (!/^[a-f0-9]{64}$/u.test(revision) || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(operationId))
    throw new HttpApiException('请提供提货点版本和本次操作编号', 412, 412);
  const intent = { revision, operationId };
  if (action === 'save') {
    const body = await legacyWriteBody(request, 64 * 1024);
    if (!Object.keys(body).some(key => key !== 'id')) throw new ValidateException('请输入提货点资料');
    const result = await service.legacy(id ? 'update' : 'create', id, body, actor, intent);
    return jsonOk(c, { id: result.result.id }, '提货点已保存');
  }
  if (await readBoundedUtf8Text(request, 1024) !== '') throw new ValidateException('此操作不接受正文');
  if (action === 'show') {
    const is_show = Number(c.req.param('is_show'));
    await service.legacy('show', id, { is_show }, actor, intent);
    return jsonOk(c, { id, is_show }, '营业状态已更新');
  }
  const row = await service.detail(id, query, actor, true);
  if (row.revision !== revision) throw new HttpApiException('目录版本已变化，请先核对原回执', 409, 409);
  const restoring = row.info.is_del === 1;
  await service.legacy(restoring ? 'restore' : 'delete', id, {}, actor, intent);
  return jsonOk(c, { id, is_del: restoring ? 0 : 1 }, restoring ? '提货点已恢复' : '提货点已回收');
}

export const save = (c: C) => write(c, 'save');
export const show = (c: C) => write(c, 'show');
export const recycle = (c: C) => write(c, 'recycle');
