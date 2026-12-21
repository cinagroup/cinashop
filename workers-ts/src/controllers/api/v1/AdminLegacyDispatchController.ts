import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { dispatchBatch, dispatchOrder } from '@/services/admin/AdminLegacyDispatch';
import { batchDispatchInput, dispatchInput } from '@/services/admin/AdminLegacyDispatchInput';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function dispatchActor(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  const id = c.get('adminId'), request = c.req.raw;
  if (!id || id !== c.get('adminInfo')?.id || id !== c.get('socketAuthId')) throw new AuthException('请重新登录');
  if (['x-supplier-id', 'x-tenant-id', 'x-store-id', 'x-admin-id', 'x-merchant-id',
    'x-method-override', 'x-http-method-override', 'x-http-method'].some(name => request.headers.has(name)))
    throw new ValidateException('请勿覆盖身份或操作');
  return { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

export async function batch(c: Context<AppHonoEnv>) {
  const actor = dispatchActor(c), request = c.req.raw;
  const command = batchDispatchInput(await legacyWriteBody(request, 8192), request.headers.get('Idempotency-Key'));
  const result = await dispatchBatch(c.get('container'), c.env, actor, command);
  return jsonOk(c, result, '已受理批量电子面单任务');
}

function dispatch(supplier: boolean, split: boolean) {
  return async (c: Context<AppHonoEnv>) => {
    const actor = dispatchActor(c), request = c.req.raw;
    const command = dispatchInput(await legacyWriteBody(request, 32768), request.headers.get('Idempotency-Key'), supplier, split);
    const result = await dispatchOrder(c.get('container'), c.env, actor, Number(c.req.param('id')), command);
    return jsonOk(c, result, result.queued ? '已受理电子面单任务' : '发货成功');
  };
}

export const whole = dispatch(false, false);
export const split = dispatch(false, true);
export const supplierWhole = dispatch(true, false);
export const supplierSplit = dispatch(true, true);
