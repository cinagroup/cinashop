import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
import { acceptScanImage, issueScan, revokeScan, scanImages, scanOrigin, verifyScanTicket } from '@/services/admin/AdminScanUpload';
import { detectImageType, MAX_IMAGE_BYTES } from '@/services/system/AttachmentService';
import { AuthException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
const bad = () => new ValidateException('扫码上传请求无效');
const unavailable = () => new ServiceUnavailableException('扫码图片处理暂不可用');
function owner(c: C) {
  const session = c.get('socketTokenKey');
  if (!session || !/^[a-f0-9]{32}$/u.test(session)) throw new AuthException();
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0, session };
}

export const privacy: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  if (['x-supplier-id', 'x-store-id', 'x-tenant-id', 'x-merchant-id', 'x-http-method-override', 'x-method-override',
    'x-http-method', 'x-original-method'].some(key => c.req.raw.headers.has(key))) throw bad();
  await next();
};
function pid(url: URL) {
  if (url.pathname !== '/adminapi/file/scan/qrcode' || url.hash || (url.search && !/^\?pid=(?:0|[1-9]\d{0,9})$/u.test(url.search))) throw bad();
  const id = Number(url.searchParams.get('pid') ?? '0');
  if (id > 2147483647) throw bad();
  return id;
}
export const confirmIssue = privateConfirmedAdminGet('X-Admin-Confirmed', (_, url) => 'scan-upload:' + pid(url));
export const confirmRevoke = privateConfirmedAdminGet('X-Admin-Confirmed', (c, url) => {
  const scan = c.req.header('X-Scan-Token');
  // Let the confirmation middleware reject anonymous requests before parsing a token.
  if (url.pathname !== '/adminapi/file/remove/qrcode' || url.search || url.hash) throw bad();
  return 'scan-revoke:' + (scan ?? '');
});

export async function issue(c: C) {
  return jsonOk(c, await issueScan(c.get('container'), c.env, owner(c), pid(new URL(c.req.url))));
}
export async function revoke(c: C) {
  const scan = c.req.header('X-Scan-Token');
  if (!scan || !/^[a-f0-9]{32}$/u.test(scan)) throw bad();
  return jsonOk(c, await revokeScan(c.get('container'), c.env, owner(c), scan));
}
export async function list(c: C) {
  const scan = c.req.param('scan_token');
  const url = new URL(c.req.url), req = c.req.raw;
  if (!scan || !/^[a-f0-9]{32}$/u.test(scan) || url.pathname !== '/adminapi/file/scan/image/list/' + scan
    || url.search || url.hash || req.body || req.headers.has('transfer-encoding') || (req.headers.get('content-length') ?? '0') !== '0') throw bad();
  return jsonOk(c, await scanImages(c.get('container'), c.env, owner(c), scan));
}

async function bounded(stream: ReadableStream<Uint8Array> | null, declared: string | null) {
  if (!stream || (declared !== null && (!/^[1-9]\d{0,7}$/u.test(declared) || Number(declared) > MAX_IMAGE_BYTES))) throw bad();
  const reader = stream.getReader(), chunks: Uint8Array[] = [];
  const timer = setTimeout(() => { timedOut = true; void reader.cancel().catch(() => {}); }, 15000);
  let timedOut = false, size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (timedOut) throw bad();
      if (done) break;
      size += value.length;
      if (size > MAX_IMAGE_BYTES) { void reader.cancel().catch(() => {}); throw bad(); }
      chunks.push(value);
    }
  } finally { clearTimeout(timer); reader.releaseLock(); }
  if (size < 16 || (declared !== null && Number(declared) !== size)) throw bad();
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

// Decode and re-encode before storing any bytes from a phone. Never keep
// original filenames, EXIF data, active formats or provider diagnostics.
async function photo(c: C): Promise<File> {
  const req = c.req.raw;
  const mime = req.headers.get('content-type');
  if (!mime || !['image/jpeg', 'image/png', 'image/webp'].includes(mime) || req.headers.has('content-encoding')) throw bad();
  const raw = await bounded(req.body, req.headers.get('content-length'));
  if (detectImageType(raw)?.mime !== mime) throw bad();
  if (!c.env.IMAGES || !c.env.ASSETS_BUCKET) throw unavailable();
  try {
    const stream = () => new Blob([raw]).stream();
    const info = await c.env.IMAGES.info(stream());
    if (!('width' in info) || !('height' in info) || !Number.isSafeInteger(info.width) || !Number.isSafeInteger(info.height)
      || info.width < 1 || info.height < 1 || info.width > 8192 || info.height > 8192 || info.width * info.height > 16_000_000) throw bad();
    const output = (await c.env.IMAGES.input(stream()).output({ format: mime === 'image/png' ? 'image/png' : 'image/jpeg', quality: 90 })).response();
    const type = mime === 'image/png' ? 'image/png' : 'image/jpeg';
    if (!output.ok || output.headers.get('content-type') !== type) throw unavailable();
    const safe = await bounded(output.body, output.headers.get('content-length'));
    if (detectImageType(safe)?.mime !== type) throw unavailable();
    return new File([safe], type === 'image/png' ? 'scan.png' : 'scan.jpg', { type });
  } catch (error) { if (error instanceof ValidateException) throw error; throw unavailable(); }
}

type PhoneEnv = AppHonoEnv & { Variables: { scanTicket?: ReturnType<typeof verifyScanTicket> } };
export const ticketAuth: MiddlewareHandler<PhoneEnv> = async (c, next) => {
  const ticket = verifyScanTicket(c.env, c.req.header('X-Scan-Ticket') ?? '');
  const url = new URL(c.req.url);
  if (url.pathname !== '/adminapi/file/scan/upload' || url.search || url.hash || c.req.method !== 'POST'
    || c.req.header('Origin') !== scanOrigin(c.env) || (c.req.header('Sec-Fetch-Site') ?? 'same-origin') !== 'same-origin'
    || ['authorization', 'authori-zation', 'cookie'].some(key => c.req.raw.headers.has(key))) throw bad();
  c.set('scanTicket', ticket);
  await next();
};

export async function upload(c: Context<PhoneEnv>) {
  const ticket = c.get('scanTicket');
  if (!ticket) throw new AuthException();
  return jsonOk(c, await acceptScanImage(c.get('container'), c.env, ticket, () => photo(c)));
}
