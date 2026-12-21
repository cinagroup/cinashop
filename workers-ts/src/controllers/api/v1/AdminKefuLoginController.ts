import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { kefuWorkBenchOrigin } from '@/services/kefu/KefuWorkBenchEntry';
import { kefuLoginTarget } from '@/services/kefu/KefuLoginTarget';
import { ApiErrorCode, ApiException, AuthException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function entry(c: Context<AppHonoEnv>) {
  const req = c.req.raw, headers = req.headers, id = c.req.param('id') ?? '';
  if (req.method !== 'GET') return c.body(null,405,{Allow:'GET'});
  if (req.body !== null || /[?#]/u.test(req.url) || !/^[1-9]\d{0,9}$/u.test(id)
    || Number(id)>2147483647 || (headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin'
    || (headers.get('sec-fetch-dest') ?? 'empty') !== 'empty'
    || ['x-admin-id','x-user-id','x-store-id','x-supplier-id','x-merchant-id','x-tenant-id','x-method-override',
      'x-http-method','x-http-method-override','purpose','sec-purpose','x-purpose','x-moz','content-encoding','transfer-encoding']
      .some(key=>headers.has(key))) throw new ValidateException('客服登录入口参数无效');
  const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '', expiresAt:c.get('socketTokenExp') ?? 0 };
  const unavailable = () => new ServiceUnavailableException('独立客服登录入口暂不可用');
  try {
    return jsonOk(c,await adminReadSnapshot(c.get('container'),async({db})=>{
      const permission = 'service_login.view';
      const live = await loadAdminAuthorityReadActor(db,actor,permission);
      if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(permission)
        || !['service.view','service_directory.view'].every(key=>hasAdminPermission(live.keys,key)))))
        throw new AuthException('无权打开客服登录入口',ApiErrorCode.ERR_AUTH);
      if (!kefuWorkBenchOrigin(c.env)) throw unavailable();
      const target = await kefuLoginTarget(db,c.env,Number(id),Math.min(actor.expiresAt,Math.floor(Date.now()/1000)+120));
      await assertAdminLegacyProductReadDeadline(db,actor);
      if (!target) throw new NotFoundException('没有可登录的平台客服');
      return target;
    }));
  } catch (error) {
    if (error instanceof ApiException) throw error;
    throw unavailable();
  }
}
