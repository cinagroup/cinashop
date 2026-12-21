import type { MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '@/env';
import { deliveryExportTarget, deliveryExportTemplate } from '@/services/admin/AdminLegacyDeliveryExportInput';
import { ValidateException } from '@/utils/errors';

/** Require a literal Admin path, with route-specific numeric parameters. Apply privacy
 * headers before authentication so rejected reads cannot be cached either. */
export const privateExactAdminRead: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  let expected = c.req.routePath;
  if (expected === deliveryExportTemplate) {
    const path = new URL(c.req.url).pathname;
    if (!deliveryExportTarget(path)) throw new ValidateException('批量快递发货任务编号或类型无效');
    expected = path;
  }
  if (expected === '/adminapi/agent/division/apply/examine/:id/:type') {
    const id = c.req.param('id'), type = c.req.param('type');
    if (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647 || (type !== '0' && type !== '1'))
      throw new ValidateException('代理商申请编号或审核类型无效');
    expected = '/adminapi/agent/division/apply/examine/' + id + '/' + type;
  }
  if (expected === '/adminapi/setting/config/get_system/:name') {
    const name = c.req.param('name');
    if (!name || !/^[a-z0-9_]{1,64}$/u.test(name)) throw new ValidateException('配置标识无效');
    expected = '/adminapi/setting/config/get_system/' + name;
  }
  const parameter = /\/:(id|qid|card_batch_id|type|uid|video_id)(?=\/(?:edit|status|refund_edit|decision-context)$|$)/u.exec(expected);
  if (parameter) {
    const id = c.req.param(parameter[1]);
    const couponScope = expected === '/adminapi/marketing/coupon/create/:type';
    const zero = id === '0' && (expected === '/adminapi/user/label/:uid' || couponScope);
    if (couponScope && !['0', '1', '2'].includes(id ?? '')) throw new ValidateException('优惠券类型无效');
    if (!zero && (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647))
      throw new ValidateException('读取记录 ID 无效');
    expected = expected.slice(0, parameter.index + 1) + id + expected.slice(parameter.index + parameter[0].length);
  }
  if (!['GET', 'HEAD'].includes(c.req.method) || new URL(c.req.url).pathname !== expected) {
    throw new ValidateException('读取路径或方法无效');
  }
  const request = c.req.raw;
  const length = request.headers.get('content-length');
  if (request.body !== null || request.headers.has('transfer-encoding') || (length !== null && length !== '0'))
    throw new ValidateException('读取请求不能携带正文');
  // URLSearchParams alone silently repairs malformed UTF-8 and percent escapes.
  const { search, searchParams } = new URL(request.url);
  if (search.length > 8192) throw new ValidateException('读取参数过长');
  try { decodeURIComponent(search); }
  catch { throw new ValidateException('读取参数编码无效'); }
  const seen = new Set<string>();
  for (const [key, value] of searchParams) {
    // Only explicitly supported array serializers may repeat a key. Their domain
    // parsers also validate the values, length and mutually exclusive notations.
    const array = (expected === '/adminapi/work/group_template_chat' && key === 'time[]' && searchParams.getAll(key).length === 2)
      || (expected === '/adminapi/work/welcome/list' && key === 'userids')
      || (expected === '/adminapi/export/storeProduct' && ['cate_id[]', 'brand_id[]', 'store_label_id[]'].includes(key));
    if (!key || (seen.has(key) && !array) || /[\p{Cc}]/u.test(key + value)) throw new ValidateException('读取参数无效或重复');
    seen.add(key);
  }
  await next();
};
