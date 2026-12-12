import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminDiscountPackageService } from '@/services/activity/AdminDiscountPackageService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
type Row = Record<string, unknown>;
const fields = ['id', 'title', 'image', 'type', 'is_limit', 'limit_num', 'link_ids', 'is_time', 'time',
  'start_time', 'stop_time', 'sort', 'free_shipping', 'status', 'is_support_refund', 'products',
  'delivery_type', 'freight', 'custom_form'];

function checkedRow(input: unknown, allowed: string[]): Row {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !allowed.includes(key))) throw new ValidateException('套餐字段无效');
  return input as Row;
}
function integer(value: unknown) {
  if ((typeof value !== 'string' && typeof value !== 'number') ||
      !/^(0|[1-9][0-9]{0,9})$/u.test(String(value)) || Number(value) > 2_147_483_647)
    throw new ValidateException('套餐数字字段无效');
}
function single(row: Row, names: string[]) {
  const present = names.filter(name => Object.hasOwn(row, name));
  if (present.length !== 1) throw new ValidateException('套餐字段缺失或重复');
  return row[present[0]];
}

// The shared service also accepts alternate spellings and uses Number() for
// IDs. Keep the old snake-case form unambiguous before passing it through.
function validate(body: Row) {
  checkedRow(body, fields);
  for (const key of ['id', 'type', 'limit_num', 'start_time', 'stop_time', 'sort', 'freight'])
    if (body[key] !== undefined) integer(body[key]);
  for (const field of [body.title, body.image])
    if (typeof field === 'string' && /[\p{Cc}\ud800-\udfff]/u.test(field)) throw new ValidateException('套餐文字无效');
  if (typeof body.image === 'string') {
    const image = body.image.trim();
    if (!/^(https:\/\/|\/(?!\/))/u.test(image) || /[\s\\]/u.test(image)) throw new ValidateException('套餐图片无效');
    if (image.startsWith('https://')) {
      let url: URL;
      try { url = new URL(image); } catch { throw new ValidateException('套餐图片无效'); }
      if (url.username || url.password) throw new ValidateException('套餐图片无效');
    }
  }
  if (body.time !== undefined && (body.start_time !== undefined || body.stop_time !== undefined))
    throw new ValidateException('套餐时间重复');
  if (body.time !== undefined) {
    const timed = body.is_time === true || body.is_time === 1 || body.is_time === '1';
    if (!Array.isArray(body.time) || body.time.length !== (timed ? 2 : 0))
      throw new ValidateException('套餐时间无效');
    if (timed && (typeof body.time[0] !== 'string' || typeof body.time[1] !== 'string'
      || body.time[0] < '1970-01-02' || body.time[1] > '2038-01-18'))
      throw new ValidateException('套餐时间超出范围');
  }
  if (body.link_ids !== undefined && body.link_ids !== '') {
    const labels = typeof body.link_ids === 'string' ? body.link_ids.split(',') : body.link_ids;
    if (!Array.isArray(labels)) throw new ValidateException('套餐标签无效');
    for (const label of labels)
      integer(typeof label === 'object' ? checkedRow(label, ['id']).id : label);
  }
  if (!Array.isArray(body.products)) throw new ValidateException('套餐商品无效');
  for (const item of body.products) {
    const row = checkedRow(item, ['product_id', 'id', 'type', 'required', 'skus', 'attr', 'attr_value']);
    integer(single(row, ['product_id', 'id']));
    if (row.type !== undefined && row.required !== undefined) throw new ValidateException('主商品字段重复');
    const skus = single(row, ['skus', 'attr', 'attr_value']);
    if (!Array.isArray(skus)) throw new ValidateException('套餐规格无效');
    for (const sku of skus) single(checkedRow(sku, ['base_unique', 'unique', 'price']), ['base_unique', 'unique']);
  }
}

export async function save(c: C) {
  const body = await legacyWriteBody(c.req.raw, 512 * 1024);
  validate(body);
  return jsonOk(c, await new AdminDiscountPackageService(c.get('container')).save(body), '保存成功');
}
export async function remove(c: C) {
  if (c.req.raw.body !== null) throw new ValidateException('删除操作不接受请求体');
  const id = Number(c.req.param('id'));
  return jsonOk(c, await new AdminDiscountPackageService(c.get('container')).remove(id), '删除成功');
}
