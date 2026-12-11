import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminProductShippingTemplateOptionsService } from '@/services/admin/AdminProductShippingTemplateOptionsService';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

export async function legacy(c: C) {
  const raw = new URL(c.req.url).searchParams.getAll('id').at(-1)?.trim() ?? '';
  const parsed = /^[+-]?\d+$/u.test(raw) ? Number(raw) : 0;
  // An ID outside the product key range cannot match a stored product.
  const id = parsed >= -2_147_483_648 && parsed <= 2_147_483_647 ? parsed : 0;
  const actor = {
    id: c.get('adminId') ?? 0,
    authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0,
  };
  const service = new AdminProductShippingTemplateOptionsService(c.get('container'));
  return jsonOk(c, await service.list(id, actor));
}
