import { extractToken } from '@/middleware/auth';
import { verifyToken } from '@/utils/jwt';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { SupplierProductVideoUploadService, PRODUCT_VIDEO_CHUNK_BYTES, PRODUCT_VIDEO_MAX_BYTES, productVideoUploadId } from '@/services/supplier/SupplierProductVideoUploadService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { issueVideoGrant, videoInitialization } from '@/services/product/ProductVideoUploadGrant';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { boundedMultipartVideoChunk } from '../system/AttachmentController';

type C = Context<AppHonoEnv>;
async function context(c: C, keyRequest = false) {
  c.header('Cache-Control', 'private, no-store'); c.header('Pragma', 'no-cache');
  if (!keyRequest && new URL(c.req.url).searchParams.size) throw new ValidateException('视频上传不接受查询参数');
  const token = extractToken(c), supplierId = c.get('supplierId'), identity = c.get('supplierAdminInfo');
  if (!token || !supplierId || !identity) throw new AuthException();
  let claims: Awaited<ReturnType<typeof verifyToken>>;
  try { claims = await verifyToken(token, c.env.APP_KEY); } catch { throw new AuthException('登录已过期', ApiErrorCode.ERR_EXPIRED); }
  if (claims.type !== 'supplier' || claims.id !== identity.id || !claims.auth) throw new AuthException('供应商会话无效', ApiErrorCode.ERR_AUTH);
  return { service: new SupplierProductVideoUploadService(c.get('container'), c.env), actor: {
    id: claims.id, supplierId, authVersion: claims.auth, expiresAt: claims.exp } };
}
async function empty(c: C) { if (await readBoundedUtf8Text(c.req.raw, 1024) !== '') throw new ValidateException('视频操作不接受正文'); }
export async function tempKeys(c: C) {
  const { actor } = await context(c, true);
  return jsonOk(c, await issueVideoGrant(c, actor, productVideoUploadId, PRODUCT_VIDEO_MAX_BYTES, PRODUCT_VIDEO_CHUNK_BYTES));
}
export async function initialize(c: C) {
  const { service, actor } = await context(c), id = productVideoUploadId(c.req.param('uploadId'));
  const manifest = parseLevelActivationJson(await readBoundedUtf8Text(c.req.raw, 16 * 1024));
  const input = videoInitialization(c, actor, id, manifest);
  return jsonOk(c, await service.initialize(id, input.manifest, input.actor));
}
export async function query(c: C) { const { service, actor } = await context(c); return jsonOk(c, await service.query(c.req.param('uploadId'), actor)); }
export async function cancel(c: C) { const { service, actor } = await context(c); await empty(c); return jsonOk(c, await service.cancel(c.req.param('uploadId'), actor)); }
export async function complete(c: C) { const { service, actor } = await context(c); await empty(c); return jsonOk(c, await service.complete(c.req.param('uploadId'), actor)); }
export async function preview(c: C) { const { service, actor } = await context(c); return jsonOk(c, await service.preview(c.req.param('uploadId'), actor)); }
export async function part(c: C) {
  const { service, actor } = await context(c), id = productVideoUploadId(c.req.param('uploadId')), rawIndex = c.req.param('part') ?? '';
  if (!/^[1-9]\d{0,2}$/.test(rawIndex) || Number(rawIndex) > 100) throw new ValidateException('视频分片序号无效');
  await service.authorizeChunk(id, actor);
  const mime = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!['application/octet-stream', 'video/mp4'].includes(mime)) throw new ValidateException('视频分片须为原始二进制正文');
  const declared = c.req.header('content-length');
  if (declared !== undefined && (!/^[1-9]\d*$/.test(declared) || Number(declared) > PRODUCT_VIDEO_CHUNK_BYTES)) throw new ValidateException('视频分片不能超过5 MiB');
  const reader = c.req.raw.body?.getReader(); if (!reader) throw new ValidateException('视频分片不能为空');
  const chunks: Uint8Array[] = []; let length = 0;
  for (;;) { const item = await reader.read(); if (item.done) break; length += item.value.byteLength;
    if (length > PRODUCT_VIDEO_CHUNK_BYTES) { await reader.cancel(); throw new ValidateException('视频分片不能超过5 MiB'); } chunks.push(item.value); }
  if (!length || declared !== undefined && length !== Number(declared)) throw new ValidateException('视频分片长度未能确认');
  const bytes = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return jsonOk(c, await service.putPart(id, Number(rawIndex), bytes, actor));
}
export async function legacyUpload(c: C) {
  const { service, actor } = await context(c);
  // Middleware checks attachment.manage before multipart buffering; the service
  // repeats the live SQL authority before every reservation/publication.
  return jsonOk(c, await service.legacyUpload(await boundedMultipartVideoChunk(c, true), actor));
}
export async function registerExternal(c: C) {
  const { service, actor } = await context(c), body = parseLevelActivationJson(await readBoundedUtf8Text(c.req.raw, 4096));
  return jsonOk(c, await service.registerExternal(body, actor));
}
