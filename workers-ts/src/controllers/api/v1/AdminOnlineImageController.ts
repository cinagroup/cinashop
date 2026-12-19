import { and, eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemAttachmentCategory as category } from '@/models/schema';
import { acquireAdminAuthorityWriteBarrier, adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { prepareAdminImage } from '@/services/admin/AdminImageImport';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { AttachmentService } from '@/services/system/AttachmentService';
import { followImportedImageUrl } from '@/services/wechat/WechatFollowPosterService';
import { getTokenBucket } from '@/utils/cache';
import { ApiErrorCode, AuthException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { md5 } from '@/utils/jwt';

const grant = 'attachment_remote.manage';
const bad = () => new ValidateException('请指定允许的 HTTPS 图片地址和平台图片分类');
const unavailable = () => new ServiceUnavailableException('网络图片导入暂不可用');

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant) || !hasAdminPermission(live.keys, 'attachment.manage'))))
    throw new AuthException('无权导入平台网络图片', ApiErrorCode.ERR_AUTH);
}

// Reuse the strict CDN raster-path policy, but never the follow-code trust
// list or the default storefront origin. Only explicitly commissioned public
// image hosts are acceptable. Do not normalize path traversal or credentials.
function target(value: unknown, env: Env & { ADMIN_IMAGE_IMPORT_ORIGINS?: string }) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\/[a-z0-9.-]+\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:jpe?g|png|webp)$/u.test(value)) throw bad();
  if (!env.ADMIN_IMAGE_IMPORT_ORIGINS?.trim() || !env.IMAGES || !env.ASSETS_BUCKET || !env.APP_KEY) throw unavailable();
  try {
    if (value === followImportedImageUrl(value, { WECHAT_FOLLOW_IMAGE_ORIGINS: env.ADMIN_IMAGE_IMPORT_ORIGINS })) return value;
  } catch (error) { if (error instanceof ServiceUnavailableException) throw unavailable(); }
  throw bad();
}

async function download(env: Env, url: string) {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { abort.abort(); reject(unavailable()); }, 15000);
  });
  try {
    const task = async () => {
      // Worker fetch has no cookie jar. Start with a fresh URL and an exact
      // header list. Explicitly omit credentials on Fetch implementations with a jar.
      const options = { signal: abort.signal, redirect: 'manual', credentials: 'omit',
        headers: { Accept: 'image/png, image/jpeg, image/webp', 'Accept-Encoding': 'identity' } } as const;
      const response = await fetch(url, options);
      const mime = url.endsWith('.png') ? 'image/png' : url.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
      if (abort.signal.aborted || response.status !== 200 || response.redirected || response.url && response.url !== url
        || response.headers.get('content-type') !== mime || response.headers.has('content-encoding')) {
        void response.body?.cancel().catch(() => {});
        throw unavailable();
      }
      return prepareAdminImage(env, response, 'online');
    };
    return await Promise.race([task(), deadline]);
  } catch (error) {
    if (error instanceof ValidateException) throw error;
    throw unavailable();
  } finally { clearTimeout(timer); }
}

export async function upload(c: Context<AppHonoEnv>) {
  const req = c.req.raw;
  if (['x-http-method-override', 'x-method-override', 'x-original-method', 'x-http-method',
    'x-store-id', 'x-tenant-id', 'x-merchant-id', 'x-supplier-id'].some(key => req.headers.has(key))) throw bad();
  const body = await legacyWriteBody(req, 4096);
  const pid = Object.hasOwn(body, 'pid') ? body.pid : 0;
  if (Object.keys(body).some(key => key !== 'pid' && key !== 'url')
    || typeof pid !== 'number' || !Number.isInteger(pid) || pid < 0 || pid > 2147483647) throw bad();
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const session = c.get('socketTokenKey');
  const container = c.get('container');
  const check = async () => {
    await adminReadSnapshot(container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, actor, grant));
      if (pid) {
        const [found] = await db.select({ id: category.id }).from(category).where(and(eq(category.id, pid),
          eq(category.type, 1), eq(category.relationId, 0), eq(category.fileType, 1)));
        if (!found) throw new NotFoundException('平台图片分类不存在');
      }
      await assertAdminLegacyProductReadDeadline(db, actor);
    }).catch(adminAuthorityWriteError);
  };
  await check();
  const url = target(body.url, c.env);
  const file = await download(c.env, url);
  await check();
  const result = await new AttachmentService(container, c.env).uploadAuthorizedAdminImage(file, pid, {
    session: async () => {
      if (target(body.url, c.env) !== url || !session) throw unavailable();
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
      await recordLegacyMutation(tx, { adminId: actor.id, type: 'attachment_remote', page: '网络图片上传',
        path: '/adminapi/file/online/upload', method: 'POST', action: 'image:' + id + ':category:' + pid });
      authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
      await assertAdminLegacyProductReadDeadline(tx, actor);
    },
  }).catch(adminAuthorityWriteError);
  return jsonOk(c, result);
}
