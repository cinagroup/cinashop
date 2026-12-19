import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyDirectoryService } from '@/services/admin/AdminLegacyDirectoryService';
import { attachmentMoveForm } from '@/services/admin/AdminLegacyAttachmentMoveForm';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
function context(c: C) {
  const service = new AdminLegacyDirectoryService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
  return { service, query: new URL(c.req.url).searchParams };
}
export async function city(c: C) {
  const { service, query } = context(c);
  return jsonOk(c, await service.city(query));
}
export async function uploadWay(c: C) {
  const { service, query } = context(c);
  return jsonOk(c, await service.uploadWay(query));
}
export async function moveForm(c: C) {
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  return jsonOk(c, await attachmentMoveForm(c.get('container'), actor, new URL(c.req.url).searchParams));
}
export async function fileCategory(c: C) {
  const { service, query } = context(c);
  return jsonOk(c, await service.fileCategory(c.req.param('id') ?? '', query));
}
export async function userLabelCategory(c: C) {
  const { service, query } = context(c);
  return jsonOk(c, await service.userLabelCategory(c.req.param('id') ?? '', query));
}
