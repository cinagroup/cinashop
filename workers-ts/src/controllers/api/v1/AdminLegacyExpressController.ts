import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminExpressService } from '@/services/admin/AdminExpressService';
import { jsonOk } from '@/utils/json';
import { ServiceUnavailableException } from '@/utils/errors';
import { newExpressValues } from '../../../../../view/common/expressAuthor';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function context(c: C) {
  return {
    service: new AdminExpressService(c.get('container'), c.env),
    query: new URL(c.req.url).searchParams,
    actor: { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 },
  };
}

export async function detail(c: C) {
  const { service, query, actor } = context(c);
  const { item } = await service.detail(c.req.param('id'), query, actor);
  // Return only the public carrier DTO used by the existing freight list.
  return jsonOk(c, item);
}

export async function createForm(c: C) {
  const { service, query, actor } = context(c);
  const catalog = await service.catalog(query, actor);
  if (!catalog.write_ready) throw new ServiceUnavailableException('快递操作回执未就绪');
  if (catalog.count >= 5000) throw new ServiceUnavailableException('快递目录已达5000项');
  const initial = newExpressValues();
  return jsonOk(c, {
    title: '新增快递公司', action: 'freight/express', method: 'POST',
    rules: [
      { field: 'name', type: 'input', title: '快递公司名称', value: initial.name, props: { maxlength: 64 },
        validate: [{ required: true, message: '请输入快递公司名称' }] },
      { field: 'code', type: 'input', title: '快递编码', value: initial.code, props: { maxlength: 50 },
        validate: [{ required: true, message: '请输入快递编码' }] },
      { field: 'sort', type: 'inputNumber', title: '排序', value: initial.sort },
      { field: 'is_show', type: 'radio', title: '显示状态', value: initial.isShow,
        options: [{ value: 1, label: '显示' }, { value: 0, label: '隐藏' }] },
    ],
  });
}
