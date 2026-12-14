import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { refusalForm, refuseByOrder, type RefusalDomain } from '@/services/admin/AdminLegacyOrderRefusal';
import { AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function context(c: C) {
  const id = c.get('adminId');
  if (!id || id !== c.get('socketAuthId') || id !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  if (new URL(c.req.url).search || ['x-supplier-id', 'x-store-id', 'x-merchant-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('订单售后操作不接受查询或租户选择');
  return { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

async function open(c: C, domain: RefusalDomain) {
  const actor = context(c);
  return jsonOk(c, await refusalForm(c.get('container'), actor, c.env, Number(c.req.param('id')), domain));
}

async function submit(c: C, domain: RefusalDomain) {
  const actor = context(c);
  if (c.req.header('X-Refund-Operation-Scope') !== 'v1:admin:' + actor.id)
    throw new HttpApiException('请核对退款操作身份', 412, 412);
  const body = await legacyWriteBody(c.req.raw, 2048);
  return jsonOk(c, await refuseByOrder(c.get('container'), actor, c.env, Number(c.req.param('id')),
    c.req.header('Idempotency-Key'), body, domain), '已拒绝售后申请');
}

export const form = (c: C) => open(c, 'platform');
export const save = (c: C) => submit(c, 'platform');
export const supplierForm = (c: C) => open(c, 'supplier');
export const supplierSave = (c: C) => submit(c, 'supplier');
