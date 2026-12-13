import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { adminAuthorityWriteError } from '@/services/admin/AdminAuthorityWriteService';
import { registrationSettings, saveRegistrationSettings } from '@/services/admin/AdminLegacyRegistrationSettings';
import { AdminLevelActivationService } from '@/services/admin/AdminLevelActivationService';
import { AdminPaidMembershipConfigService } from '@/services/admin/AdminPaidMembershipConfigService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
const actor = (c: C) => ({
  id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
});

export const privateSettings: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const type = c.req.param('type'), url = new URL(c.req.url), raw = c.req.raw;
  if (!['register', 'level', 'svip'].includes(type ?? '') || url.pathname !== '/adminapi/setting/config/user/' + type
    || url.search || ['x-store-id', 'x-merchant-id', 'x-supplier-id'].some(key => raw.headers.has(key))
    || (c.req.method !== 'POST' && (raw.body !== null || raw.headers.has('transfer-encoding')
      || (raw.headers.get('content-length') ?? '0') !== '0'))) throw new ValidateException('用户设置类型或参数无效');
  await next();
};

export async function read(c: C) {
  const db = c.get('container'), session = actor(c), type = c.req.param('type');
  try {
    if (type === 'register') return jsonOk(c, await registrationSettings(db, session));
    const service = type === 'level' ? new AdminLevelActivationService(db, c.env) : new AdminPaidMembershipConfigService(db, c.env);
    const { raw_values: _, ...view } = await service.get(session);
    return jsonOk(c, view);
  } catch (error) { return adminAuthorityWriteError(error); }
}

export async function save(c: C) {
  const db = c.get('container'), session = actor(c), type = c.req.param('type');
  const body = await legacyWriteBody(c.req.raw, (type === 'register' ? 512 : 64) * 1024);
  try {
    if (type === 'register') return jsonOk(c, await saveRegistrationSettings(db, c.env, session, body), '保存成功');
    const service = type === 'level' ? new AdminLevelActivationService(db, c.env) : new AdminPaidMembershipConfigService(db, c.env);
    return jsonOk(c, await service.save(body, { id: session.id, legacy: session }), '保存成功');
  } catch (error) { return adminAuthorityWriteError(error); }
}
