import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { CustomerServiceCatalogService } from '@/services/message/CustomerServiceCatalogService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
const catalog = (c: C) => new CustomerServiceCatalogService(c.get('container'));
const speechFields = ['title', 'message', 'cate_id', 'sort'];
const categoryFields = ['name', 'sort'];

// Allow canonical decimal form values alongside numeric JSON. Do not let
// Number() in the shared catalog coerce arrays or booleans to category IDs.
async function input(c: C, fields: readonly string[]) {
  const body = await legacyWriteBody(c.req.raw, 4096);
  for (const [key, value] of Object.entries(body)) {
    if (!fields.includes(key)) throw new ValidateException('不支持的话术字段');
    if (key === 'title' && value === null) continue;
    if (key === 'sort' || key === 'cate_id') {
      if ((typeof value !== 'number' && typeof value !== 'string') ||
          !/^(0|[1-9][0-9]{0,9})$/u.test(String(value)) || Number(value) > 2_147_483_647)
        throw new ValidateException('分类或排序无效');
    } else if (typeof value !== 'string' || /[\uD800-\uDFFF]/u.test(value) ||
               (key === 'name' && /[\u0000-\u001f\u007f]/u.test(value))) {
      throw new ValidateException('话术文本格式无效');
    }
  }
  return body;
}

function deletionId(c: C) {
  if (c.req.raw.body !== null) throw new ValidateException('删除操作不接受请求体');
  return Number(c.req.param('id'));
}

export async function speechCreate(c: C) {
  return jsonOk(c, await catalog(c).saveSpeechcraft(0, 0, await input(c, speechFields)), '创建话术成功');
}
export async function speechUpdate(c: C) {
  return jsonOk(c, await catalog(c).saveSpeechcraft(0, Number(c.req.param('id')), await input(c, speechFields)), '修改成功');
}
export async function speechDelete(c: C) {
  await catalog(c).deleteSpeechcraft(0, deletionId(c));
  return jsonOk(c, null, '删除成功');
}
export async function categoryCreate(c: C) {
  return jsonOk(c, await catalog(c).saveSpeechcraftCategory(0, 0, await input(c, categoryFields)), '添加分类成功');
}
export async function categoryUpdate(c: C) {
  return jsonOk(c, await catalog(c).saveSpeechcraftCategory(0, Number(c.req.param('id')), await input(c, categoryFields)), '修改分类成功');
}
export async function categoryDelete(c: C) {
  await catalog(c).deleteSpeechcraftCategory(0, deletionId(c));
  return jsonOk(c, null, '删除分类成功');
}
