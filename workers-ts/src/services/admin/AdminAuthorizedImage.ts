import { and, eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { systemAttachmentCategory as category } from '@/models/schema';
import { AttachmentService } from '@/services/system/AttachmentService';
import { getTokenBucket } from '@/utils/cache';
import { ApiErrorCode, AuthException, NotFoundException, ServiceUnavailableException } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { acquireAdminAuthorityWriteBarrier, adminAuthorityWriteError, loadAdminAuthorityLiveActor,
  loadAdminAuthorityReadActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const policies = {
  config: { grant:'config_image_upload.manage', type:'config_image_upload', page:'商城基础配置图片上传',
    path:'/adminapi/setting/config/upload' },
  online: { grant:'attachment_remote.manage', type:'attachment_remote', page:'网络图片上传',
    path:'/adminapi/file/online/upload' },
} as const;

// Slow image decoding and R2 writes run outside the SQL transaction. Recheck
// the live authority around acquisition and again with locks before commit.
export async function importAdminImage(c: Context<AppHonoEnv>, kind: keyof typeof policies, pid: number,
  acquire: () => Promise<File>, verifySource: () => void) {
  const { grant, type, page, path } = policies[kind];
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const session = c.get('socketTokenKey');
  const container = c.get('container');
  function authorize(live: AdminAuthorityLiveActor) {
    if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant)
      || !hasAdminPermission(live.keys, 'attachment.manage')
      || (kind === 'config' && !hasAdminPermission(live.keys, 'config.manage')))))
      throw new AuthException(kind === 'config' ? '无权上传商城配置图片' : '无权导入平台网络图片', ApiErrorCode.ERR_AUTH);
  }
  const check = () => adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    if (pid) {
      const [found] = await db.select({ id: category.id }).from(category).where(and(eq(category.id, pid),
        eq(category.type, 1), eq(category.relationId, 0), eq(category.fileType, 1)));
      if (!found) throw new NotFoundException('平台图片分类不存在');
    }
    await assertAdminLegacyProductReadDeadline(db, actor);
  }).catch(adminAuthorityWriteError);
  await check();
  const file = await acquire();
  await check();
  verifySource();
  return new AttachmentService(container, c.env).uploadAuthorizedAdminImage(file, pid, {
    session: async () => {
      verifySource();
      if (!session) throw new ServiceUnavailableException('图片上传会话不可用');
      if (c.env.NODE_ENV !== 'production' && !(c.env.UPSTASH_REDIS_URL && c.env.UPSTASH_REDIS_TOKEN)) return;
      const bucket = await getTokenBucket(session, c.env);
      if (!bucket || bucket.type !== 'admin' || Number(bucket.uid) !== actor.id || md5(bucket.token) !== session)
        throw new AuthException('登录已过期', ApiErrorCode.ERR_EXPIRED);
    },
    authorize: async tx => {
      await acquireAdminAuthorityWriteBarrier(tx);
      authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    },
    finish: async (tx, id) => {
      await recordLegacyMutation(tx, { adminId: actor.id, type, page, path, method: 'POST', action: 'image:' + id + ':category:' + pid });
      authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
      await assertAdminLegacyProductReadDeadline(tx, actor);
    },
  }).catch(adminAuthorityWriteError);
}
