import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { systemAttachment } from '@/models/schema';
import { loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { adminAttachmentScope, canonicalAttachmentPath, detectImageType, MAX_IMAGE_BYTES, R2_IMAGE_TYPE } from '@/services/system/AttachmentService';
import { ApiErrorCode, AuthException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';

const grant = 'attachment_download.view';
const missing = () => new NotFoundException('原图不存在或已变更');
const unavailable = () => new ServiceUnavailableException('暂时无法读取原图');
const platformImage = /^attachments\/admin\/1\/[0-9]{4}\/(?:0[1-9]|1[0-2])\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|gif|webp)$/u;

function selection(request: Request) {
  const invalid = () => new ValidateException('请选择素材中心的原图');
  if (['range','if-range','x-admin-id','x-division-id','x-supplier-id','x-user-id','x-store-id','x-merchant-id',
    'x-tenant-id','x-http-method-override','x-original-method','x-method-override','x-http-method']
    .some(name => request.headers.has(name))) throw invalid();
  const params = new URL(request.url).searchParams;
  const id = params.get('att_id') ?? '';
  if ([...params].length !== 1 || !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647) throw invalid();
  return Number(id);
}

function approvedImage(c: Context<AppHonoEnv>, id: number) {
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 };
  if (!actor.id || actor.id !== c.get('socketAuthId') || actor.id !== c.get('adminInfo')?.id)
    throw new AuthException('请重新登录');
  return adminReadSnapshot(c.get('container'), async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, grant);
    if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant) || !live.keys.has('attachment.view'))))
      throw new AuthException('无权下载原图', ApiErrorCode.ERR_AUTH);
    const rows = await db.select().from(systemAttachment).where(eq(systemAttachment.attId,id)).limit(2);
    const row = rows[0], scope = adminAttachmentScope(), path = canonicalAttachmentPath(id);
    if (rows.length !== 1 || row.type !== scope.type || row.relationId !== scope.relationId || row.moduleType !== scope.moduleType ||
        row.imageType !== R2_IMAGE_TYPE || row.fileType !== 1 || row.attDir !== path || row.sattDir !== path) throw missing();
    const extension = platformImage.exec(row.name)?.[1], size = row.attSize.trimEnd(), mime = row.attType.trimEnd();
    if (!extension || mime !== 'image/' + (extension === 'jpg' ? 'jpeg' : extension)
      || !/^[1-9]\d{0,7}$/u.test(size) || Number(size) > MAX_IMAGE_BYTES) throw missing();
    await assertAdminLegacyProductReadDeadline(db,actor);
    return { key: row.name, size: Number(size), mime, extension };
  });
}

export async function download(c: Context<AppHonoEnv>) {
  const id = selection(c.req.raw);
  const file = await approvedImage(c,id);
  // Close the snapshot before object I/O. Recheck the actor and the selected
  // binding in a fresh snapshot before any bytes leave the Worker.
  let object: R2ObjectBody | null;
  try { object = await c.env.ASSETS_BUCKET.get(file.key); }
  catch { throw unavailable(); }
  if (!object) throw missing();
  if (object.key !== file.key || object.size !== file.size || object.httpMetadata?.contentType !== file.mime
    || object.customMetadata?.ownerType !== '1' || object.customMetadata?.ownerId !== '0') {
    await object.body.cancel().catch(() => {});
    throw missing();
  }
  let bytes: ArrayBuffer;
  try { bytes = await object.arrayBuffer(); }
  catch { throw unavailable(); }
  if (bytes.byteLength !== file.size || detectImageType(new Uint8Array(bytes))?.mime !== file.mime) throw missing();
  const current = await approvedImage(c,id);
  if (current.key !== file.key || current.size !== file.size || current.mime !== file.mime) throw missing();
  return new Response(bytes, { headers: {
    'Cache-Control':'private, no-store', 'Content-Type':'application/octet-stream',
    'Content-Disposition': `attachment; filename="image-${id}.${file.extension}"`,
    'X-Content-Type-Options':'nosniff', 'Content-Security-Policy':"default-src 'none'; sandbox",
  } });
}
