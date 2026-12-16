import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { SupplierProductCategoryService } from '@/services/supplier/SupplierProductCategoryService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';
import { categoryActor } from './SupplierProductCategoryController';

export async function update(c: Context<AppHonoEnv>) {
  const id = c.req.param('id'), url = new URL(c.req.url);
  if (!id || !/^[1-9]\d{0,9}$/.test(id) || url.pathname !== `/supplierapi/product/category/set_category/${id}`
    || url.search || c.req.header('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ValidateException('分类快捷编辑请求无效');
  }
  const raw = await readBoundedUtf8Text(c.req.raw, 1024);
  let input: unknown;
  try { input = JSON.parse(raw); } catch { throw new ValidateException('分类快捷编辑正文无效'); }
  // JSON.parse validates syntax but silently overwrites duplicate keys. Match entire
  // strings (including values) so punctuation inside a category name is not a key.
  const keys = [...raw.matchAll(/"(?:[^"\\]|\\.)*"([\t\n\r ]*:)?/gu)].filter(match => match[1]);
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 2
    || keys.length !== 2) throw new ValidateException('分类快捷编辑字段无效或重复');
  // As in the category tree, only the authenticated supplier determines ownership. Ignore legacy tenant headers.
  const supplierId = c.get('supplierId');
  const actor = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || actor.id !== c.get('supplierAdminId')) throw new ValidateException('供应商身份无效');
  const service = new SupplierProductCategoryService(c.get('container'));
  const result = await service.quickEdit(supplierId, Number(id), input as Record<string, unknown>, actor);
  return jsonOk(c, result, '分类修改成功');
}
