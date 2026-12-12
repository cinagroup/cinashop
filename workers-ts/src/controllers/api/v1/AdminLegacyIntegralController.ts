import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { StoreIntegralOrderService } from '@/services/activity/StoreIntegralOrderService';
import { AdminIntegralBatchService } from '@/services/admin/AdminIntegralBatchService';
import { AdminIntegralCategoryService, type IntegralCategoryOperation } from '@/services/admin/AdminIntegralCategoryService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function actor(c: C) {
  const admin = c.get('adminInfo');
  if (!admin) throw new ValidateException('管理员身份不存在');
  return { id: admin.id };
}

async function category(c: C, operation: IntegralCategoryOperation) {
  const body = await legacyWriteBody(c.req.raw, 4096);
  if (operation === 'status') {
    if ('is_show' in body) throw new ValidateException('显示状态只能通过路径指定');
    body.is_show = Number(c.req.param('is_show'));
  }
  return jsonOk(c, await new AdminIntegralCategoryService(c.get('container'))
    .mutate(operation, c.req.param('id'), body, actor(c)), '操作成功');
}

export const create = (c: C) => category(c, 'create');
export const update = (c: C) => category(c, 'update');
export const remove = (c: C) => category(c, 'delete');
export const visibility = (c: C) => category(c, 'status');

export async function batch(c: C) {
  const input = await legacyWriteBody(c.req.raw, 768000);
  return jsonOk(c, await new AdminIntegralBatchService(c.get('container'), c.env.APP_KEY)
    .create(input, actor(c)), '批量添加成功');
}

function positive(value: string | null, max: number, fallback?: number) {
  if (value === null) return fallback;
  if (!/^[1-9][0-9]{0,9}$/u.test(value) || Number(value) > max) throw new ValidateException('积分订单查询参数无效');
  return Number(value);
}

export async function orders(c: C) {
  const params = new URL(c.req.url).searchParams;
  for (const key of params.keys()) {
    if (!['page','limit','uid','order_id','status','paid'].includes(key)) throw new ValidateException('不支持的订单筛选项');
  }
  const page = positive(params.get('page'), 10001, 1)!;
  const limit = positive(params.get('limit'), 100, 10)!;
  const uid = positive(params.get('uid'), 2_147_483_647);
  const status = params.get('status') || '', paid = params.get('paid') || '';
  const orderId = params.get('order_id') || undefined;
  if ((page - 1) * limit > 10000 || !['', '0', '1'].includes(paid)
    || !['', '-2', '-1', '0', '1', '2', '3', '4'].includes(status)
    || (orderId && (orderId.length > 64 || orderId.trim() !== orderId)))
    throw new ValidateException('积分订单筛选或分页无效');
  const query = { page, limit, uid, orderId, status: status ? Number(status) : undefined, paid: paid ? Number(paid) : undefined };
  return jsonOk(c, await adminReadSnapshot(c.get('container'), db => new StoreIntegralOrderService(db, c.env).adminList(query)));
}

export async function chart(c: C) {
  if (new URL(c.req.url).searchParams.size) throw new ValidateException('积分订单全量统计不接受筛选参数');
  return jsonOk(c, await adminReadSnapshot(c.get('container'), db => new StoreIntegralOrderService(db, c.env).adminChart()));
}
