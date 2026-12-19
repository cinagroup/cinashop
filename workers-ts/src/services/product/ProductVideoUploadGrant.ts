import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { extractToken } from '@/middleware/auth';
import { ApiErrorCode, AuthException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityReadActor, type AdminAuthorityActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from '@/services/supplier/SupplierVideoAuthority';

type C = Context<AppHonoEnv>;
type Actor = AdminAuthorityActor | SupplierVideoActor;
const maxAge = 300;
const invalid = () => new ValidateException('视频上传凭证无效或已过期，请重新申请');
const now = () => Math.floor(Date.now() / 1000);

function signature(c: C, actor: Actor, id: string, digest: string, deadline: number) {
  const headers = c.req.raw.headers, token = extractToken(c);
  if (!('supplierId' in actor) && c.get('adminInfo')?.divisionId !== 0)
    throw new AuthException('仅允许平台视频上传', ApiErrorCode.ERR_AUTH);
  if (!token || ['authorization', 'authori-zation'].filter(h => headers.has(h)).length !== 1 ||
    ['sec-websocket-protocol','x-admin-id','x-supplier-id','x-store-id','x-merchant-id','x-tenant-id'].some(h => headers.has(h)))
    throw invalid();
  if (!c.env.APP_KEY || !c.env.ASSETS_BUCKET?.put || !c.env.ASSETS_BUCKET?.get || !c.env.ORDER_QUEUE?.send)
    throw new ServiceUnavailableException('视频上传存储或清理队列未配置');
  const scope = 'supplierId' in actor ? ['supplier', actor.supplierId] : ['admin', 0];
  return createHmac('sha256', c.env.APP_KEY).update(JSON.stringify(['product-video-init/v1', ...scope,
    actor.id, actor.authVersion, actor.expiresAt, token, id, digest, deadline])).digest();
}

// No bucket credentials or object paths leave the Worker. The first accepted
// manifest fixes the UUID's intent in the existing durable upload service.
export async function issueVideoGrant(c: C, actor: Actor, parseId: (raw: unknown) => string,
  maxBytes: number, chunkBytes: number) {
  const query = new URL(c.req.url).searchParams;
  if ([...query.keys()].some(key => !['upload_id', 'manifest_sha256'].includes(key) || query.getAll(key).length !== 1))
    throw invalid();
  const upload_id = parseId(query.get('upload_id') ?? crypto.randomUUID());
  const digest = query.get('manifest_sha256') ?? '-';
  if (query.has('manifest_sha256') && !/^[a-f0-9]{64}$/u.test(digest)) throw invalid();
  return adminReadSnapshot(c.get('container'), async ({ db }) => {
    if ('supplierId' in actor) await assertSupplierVideoAuthority(db, actor, 'supplier.attachment.manage');
    else {
      const live = await loadAdminAuthorityReadActor(db, actor, 'attachment.manage');
      if (live.divisionId !== 0) throw new AuthException('仅允许平台视频上传', ApiErrorCode.ERR_AUTH);
      await assertAdminLegacyProductReadDeadline(db, actor);
    }
    const expires_at = Math.min(now() + maxAge, actor.expiresAt);
    if (!Number.isSafeInteger(expires_at) || expires_at <= now()) throw invalid();
    const mac = Buffer.from(signature(c, actor, upload_id, digest, expires_at)).toString('hex');
    return { upload_id, actor_id: actor.id, ...('supplierId' in actor ? { supplier_id: actor.supplierId } : {}),
      expires_at, upload_token: `v1.${expires_at}.${digest}.${mac}`, max_bytes: maxBytes, max_chunk_bytes: chunkBytes };
  });
}

export function videoInitialization<T extends Actor>(c: C, actor: T, id: string, body: unknown) {
  // The original native protocol accepts exactly the five manifest fields.
  // A signed envelope cannot fall back to the native parser on any error.
  if (!body || typeof body !== 'object' || (!Object.hasOwn(body, 'upload_token') && !Object.hasOwn(body, 'manifest')))
    return { actor, manifest: body };
  const { upload_token, manifest } = body as Record<string, unknown>;
  const match = typeof upload_token === 'string' && /^v1\.([1-9]\d{9})\.(-|[a-f0-9]{64})\.([a-f0-9]{64})$/u.exec(upload_token);
  if (!match || Object.keys(body).length !== 2 || !manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw invalid();
  const deadline = Number(match[1]), digest = match[2];
  if (deadline <= now() || deadline > actor.expiresAt || deadline > now() + maxAge ||
    !timingSafeEqual(new Uint8Array(signature(c, actor, id, digest, deadline)), new Uint8Array(Buffer.from(match[3], 'hex'))))
    throw invalid();
  const { filename, total_size, chunk_size, sha256, pid } = manifest as Record<string, unknown>;
  if (digest !== '-' && digest !== createHash('sha256').update(JSON.stringify([filename, total_size, chunk_size, sha256, pid])).digest('hex'))
    throw invalid();
  // Existing pre/post SQL clock checks now cover expiry while waiting for locks.
  return { actor: { ...actor, expiresAt: deadline }, manifest };
}
