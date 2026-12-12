import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { FabSettingsRejected, FabSettingsStaleVersion } from '@/services/admin/AdminFabSettingsInput';
import { AdminFabSettingsService } from '@/services/admin/AdminFabSettingsService';
import { ThemeSettingsRejected, ThemeSettingsStaleVersion } from '@/services/admin/AdminThemeSettingsInput';
import { AdminThemeSettingsService } from '@/services/admin/AdminThemeSettingsService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
function actor(c: C) {
  const admin = c.get('adminInfo');
  if (!admin) throw new ValidateException('管理员身份不存在');
  return { id: admin.id };
}

// Only the domain services can prove that their transactions have rolled back
// before any business DML. Malformed input and journal conflicts never do.
function failed(c: C, error: unknown) {
  if (!(error instanceof ThemeSettingsStaleVersion || error instanceof ThemeSettingsRejected ||
    error instanceof FabSettingsStaleVersion || error instanceof FabSettingsRejected)) throw error;
  const theme = error instanceof ThemeSettingsStaleVersion || error instanceof ThemeSettingsRejected;
  const stale = error instanceof ThemeSettingsStaleVersion || error instanceof FabSettingsStaleVersion;
  const status = stale ? 409 : 400;
  const code = (theme ? 'THEME_SETTINGS_' : 'FAB_SETTINGS_') + (stale ? 'STALE_VERSION' : 'REJECTED');
  return c.json({ status, msg: error.message, data: { code, operation: error.operation,
    request_id: error.request_id, payload_hash: error.payload_hash } }, status);
}

export async function theme(c: C) {
  const current = await new AdminThemeSettingsService(c.get('container')).read();
  return jsonOk(c, { ...current, status: current.status ?? 0,
    editable: current.editable && !current.issues.includes('theme_missing') });
}

export async function saveTheme(c: C) {
  const body = await legacyWriteBody(c.req.raw, 4096);
  if (Object.hasOwn(body, 'status')) throw new ValidateException('主题方案只能由路径指定');
  const input = { ...body, status: Number(c.req.param('status')) };
  try {
    const saved = await new AdminThemeSettingsService(c.get('container')).save(input, actor(c), 'PUT');
    return jsonOk(c, saved, '主题保存成功');
  } catch (error) { return failed(c, error); }
}

function fabService(c: C) {
  if (c.req.url.includes('?') || c.req.url.includes('#') || c.req.raw.headers.has('transfer-encoding'))
    throw new ValidateException('悬浮按钮接口不接受额外参数');
  return new AdminFabSettingsService(c.get('container'), c.env);
}

export async function fab(c: C) {
  const { values, revision, present, editable, issues, image_previews } = await fabService(c).read();
  // Only the six stable settings and their source IDs cross the legacy API.
  // Neither arbitrary saved extensions nor template-level switches are inputs.
  return jsonOk(c, { ...values, revision, present, editable, issues, image_previews });
}

export async function saveFab(c: C) {
  const service = fabService(c);
  const { request_id, revision, ...values } = await legacyWriteBody(c.req.raw, 64 * 1024);
  try {
    return jsonOk(c, await service.save({ request_id, revision, values }, actor(c)), '悬浮按钮保存成功');
  } catch (error) { return failed(c, error); }
}
