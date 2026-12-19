import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { remindSupplier } from '@/services/admin/AdminSupplierDeliveryReminder';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function submit(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  const admin = c.get('adminId'), request = c.req.raw, headers = request.headers;
  if (!admin || admin !== c.get('adminInfo')?.id || admin !== c.get('socketAuthId')) throw new AuthException('请重新登录');
  if (request.body !== null || (headers.get('content-length') ?? '0') !== '0' ||
    ['transfer-encoding', 'content-encoding', 'x-supplier-id', 'x-store-id', 'x-tenant-id', 'x-merchant-id',
      'x-admin-id', 'x-http-method-override', 'x-method-override', 'x-http-method'].some(name => headers.has(name)))
    throw new ValidateException('发货提醒不接受正文、身份或方法覆盖');
  const actor = { id: admin, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const result = await remindSupplier(c.get('container'), c.env, actor,
    Number(c.req.param('supplier_id')), Number(c.req.param('id')), new URL(c.req.url).pathname);
  return jsonOk(c, result, result.replayed ? '本单已提醒供应商发货' : '已在供应商后台提醒发货');
}
