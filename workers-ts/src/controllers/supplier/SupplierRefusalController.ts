import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { refusalForm, submitRefusal } from '@/services/supplier/SupplierRefusal';
import { readSupplierOrderEditBody, supplierOrderEditId } from '@/services/supplier/SupplierUnpaidOrderEditInput';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';

export { privateResponse } from './SupplierMetadataRead';

async function context(c: Context<AppHonoEnv>) {
  const id = supplierOrderEditId(c.req.param('id')), url = new URL(c.req.url);
  const supplierId = c.get('supplierId');
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || url.search || url.pathname !== `/supplierapi/order/no_refund/${id}`) {
    throw new ValidateException('售后申请路径或身份无效');
  }
  return { id, actor: { ...await categoryActor(c), supplierId } };
}

export async function form(c: Context<AppHonoEnv>) {
  const { id, actor } = await context(c);
  if (c.req.raw.body || c.req.raw.headers.has('transfer-encoding') || (c.req.header('content-length') ?? '0') !== '0') {
    throw new ValidateException('读取拒绝退款表单不能携带正文');
  }
  return jsonOk(c, await refusalForm(c.get('container'), c.env, actor, id));
}

export async function submit(c: Context<AppHonoEnv>) {
  const { id, actor } = await context(c);
  if (c.req.header('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ValidateException('请提交 JSON 拒绝退款表单');
  }
  const body = await readSupplierOrderEditBody(c.req.raw);
  await submitRefusal(c.get('container'), c.env, actor, id, body);
  return jsonOk(c, { refund_id: id }, '已拒绝退款');
}