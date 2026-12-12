import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { adminAuthorityWriteError } from '@/services/admin/AdminAuthorityWriteService';
import { memberDesignInput, readLegacyMemberDesign } from '@/services/admin/AdminLegacyMemberDesignService';
import { AdminUserCenterDesignService } from '@/services/admin/AdminUserCenterDesignService';
import { UserCenterDesignRejected, UserCenterDesignStaleVersion } from '@/services/admin/AdminUserCenterDesignInput';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
export async function read(c: C) {
  if (c.req.url.includes('?')) throw new ValidateException('个人中心读取不接受查询参数');
  const { revision, data } = await readLegacyMemberDesign(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
  c.header('X-Admin-Revision', revision);
  return jsonOk(c, data);
}

export async function save(c: C) {
  const value = memberDesignInput(await legacyWriteBody(c.req.raw, 512 * 1024));
  const operationId = c.req.header('X-Admin-Operation-Id'), revision = c.req.header('X-Admin-Revision');
  try {
    const service = new AdminUserCenterDesignService(c.get('container'), c.env);
    const receipt = await service.save({ value, operationId, revision }, {
      id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
    }).catch(adminAuthorityWriteError);
    return jsonOk(c, receipt, '个人中心已保存');
  } catch (error) {
    if (!(error instanceof UserCenterDesignStaleVersion || error instanceof UserCenterDesignRejected)) throw error;
    const status = error instanceof UserCenterDesignStaleVersion ? 409 : 400;
    return c.json({ status, msg: error.message, data: {
      code: status === 409 ? 'USER_CENTER_DESIGN_STALE_VERSION' : 'USER_CENTER_DESIGN_REJECTED',
      operation: error.operation, operationId: error.operationId, payloadHash: error.payloadHash,
    } }, status);
  }
}
