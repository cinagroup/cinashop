import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { orderDeletionInput } from '@/services/order/OrderDeletionInput';
import { deleteOrders, previewOrderDeletion, type DeletionDomain } from '@/services/admin/AdminLegacyOrderDeletion';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
const invalid = () => new ValidateException('请逐单确认订单编号和删除版本');

function context(c: C) {
  const id = c.get('adminId'), headers = c.req.raw.headers;
  if (!id || id !== c.get('socketAuthId') || id !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  if (['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-revision', 'x-admin-operation-id']
    .some(name => headers.has(name))) throw invalid();
  return [c.get('container'), { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 }, c.env] as const;
}

export async function deletionPreview(c: C, domain: DeletionDomain) {
  const id = Number(c.req.param('id'));
  if (new URL(c.req.url).search !== '?action=delete' || !Number.isSafeInteger(id) || id <= 0 || id > 2147483647) throw invalid();
  return jsonOk(c, await previewOrderDeletion(...context(c), domain, id));
}

async function submit(c: C, domain: DeletionDomain) {
  const result = await deleteOrders(...context(c), domain, await orderDeletionInput(c.req.raw, c.req.param('id')));
  return jsonOk(c, result, '订单已从平台删除');
}

export const remove = (c: C) => submit(c, 'platform');
export const batch = (c: C) => submit(c, 'platform');
export const removeSupplier = (c: C) => submit(c, 'supplier');
export const supplierBatch = (c: C) => submit(c, 'supplier');
