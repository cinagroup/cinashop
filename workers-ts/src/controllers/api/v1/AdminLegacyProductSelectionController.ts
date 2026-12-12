import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { changeSelection, productSelection, productUserLabelTree } from '@/services/admin/AdminLegacyProductSelection';
import { HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { jsonFail, jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
function actor(c: C) {
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

export async function labels(c: C) {
  if (new URL(c.req.url).searchParams.size) throw new ValidateException('用户标签树不接受查询参数');
  return jsonOk(c, await productUserLabelTree(c.get('container'), actor(c)));
}

async function apply(c: C, input: ReturnType<typeof productSelection>) {
  const admin = c.get('adminInfo');
  if (!admin) throw new ValidateException('管理员身份不存在');
  try {
    const result = await changeSelection(c.get('container'), actor(c), input, {
      path: c.req.path, name: admin.realName || admin.account, ip: c.req.header('CF-Connecting-IP') ?? '',
    });
    return jsonOk(c, result, '已更新' + result.changed + '个商品');
  } catch (error) {
    // The committed PHP Axios interceptor recognizes the validation envelope on failed writes.
    if (error instanceof NotFoundException || (error instanceof HttpApiException && [409, 503].includes(error.httpStatus)))
      return jsonFail(c, error.message);
    throw error;
  }
}

export async function setShow(c: C) {
  if (await readBoundedUtf8Text(c.req.raw, 1024) !== '') throw new ValidateException('单品上下架只接受路径参数');
  return apply(c, productSelection(c.req.param('is_show') === '1' ? 'show' : 'hide', { ids: [c.req.param('id')], all: 0 }));
}
export const show = async (c: C) => apply(c, productSelection('show', await legacyWriteBody(c.req.raw, 16384)));
export const hide = async (c: C) => apply(c, productSelection('hide', await legacyWriteBody(c.req.raw, 16384)));
export const delivery = async (c: C) => apply(c, productSelection('delivery', await legacyWriteBody(c.req.raw, 16384)));
