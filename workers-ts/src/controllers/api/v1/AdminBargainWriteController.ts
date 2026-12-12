import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { saveBargain, setBargainStatus } from '@/services/activity/BargainAdminService';
import { retireBargain } from '@/services/activity/BargainRetirementService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
const fields = ['productId', 'storeName', 'price', 'minPrice', 'people', 'num', 'sort', 'stock', 'quota', 'status',
  'image', 'images', 'title', 'info', 'unitName', 'description', 'startTime', 'stopTime', 'sku', 'shipping'];
const shipping = ['deliveryType', 'freight', 'postage', 'tempId'];

function exactFields(value: unknown, allowed: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key)))
    throw new ValidateException('不支持的砍价写入字段');
  return value as Record<string, unknown>;
}

/** The generic editor ignores other activity fields. A dedicated URL accepts
 * only bargain fields and takes all target identity from its own path. */
export async function save(c: C) {
  const id = Number(c.req.param('id'));
  const input = await legacyWriteBody(c.req.raw, 64 * 1024);
  exactFields(input, id ? [...fields, 'expected'] : fields);
  if (!Object.keys(input).some(key => key !== 'expected')) throw new ValidateException('请提交砍价活动内容');
  // Match withBargainSku in the current Admin client. Never change the parent
  // price or inventory alone, or derive an activity SKU from a product ID.
  if (id && input.sku === undefined && ['productId', 'price', 'stock', 'quota'].some(field => Object.hasOwn(input, field)))
    throw new ValidateException('修改砍价商品、价格或库存须同时确认规格');
  if (input.expected !== undefined) exactFields(input.expected, ['stock', 'quota']);
  if (input.sku !== undefined) {
    const sku = exactFields(input.sku, id ? ['baseUnique', 'expected'] : ['baseUnique']);
    if (sku.expected != null) exactFields(sku.expected, ['id', 'unique', 'stock', 'quota']);
  }
  if (input.shipping !== undefined) {
    const config = exactFields(input.shipping, id ? [...shipping, 'expected'] : shipping);
    if (config.expected !== undefined) exactFields(config.expected, shipping);
  }
  const saved = await saveBargain(c.get('container'), id ? { ...input, id } : input);
  return jsonOk(c, { id: saved }, id ? '更新成功' : '创建成功');
}

function noBody(c: C) {
  if (c.req.raw.body !== null) throw new ValidateException('此操作不接受请求体');
}
export async function status(c: C) {
  noBody(c);
  await setBargainStatus(c.get('container'), { id: Number(c.req.param('id')), status: Number(c.req.param('status')) });
  return jsonOk(c, null, '操作成功');
}
export async function remove(c: C) {
  noBody(c);
  await retireBargain(c.get('container'), c.req.param('id'));
  return jsonOk(c, null, '删除成功');
}
