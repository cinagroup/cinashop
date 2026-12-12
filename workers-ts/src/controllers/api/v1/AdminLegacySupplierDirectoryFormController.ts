import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { supplierDirectoryForm } from '@/services/admin/AdminLegacySupplierDirectoryForm';
import { jsonOk } from '@/utils/json';

function read(c: Context<AppHonoEnv>, id?: string) {
  return supplierDirectoryForm(c.get('container'), c.env, {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, new URL(c.req.url).searchParams, id);
}

export async function createForm(c: Context<AppHonoEnv>) {
  return jsonOk(c, await read(c));
}

export async function editForm(c: Context<AppHonoEnv>) {
  return jsonOk(c, await read(c, c.req.param('id')));
}
