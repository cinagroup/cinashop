import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
import { acceptScanImage, issueScan, revokeScan, scanImages, scanOrigin, verifyScanTicket } from '@/services/admin/AdminScanUpload';
import { prepareAdminImage } from '@/services/admin/AdminImageImport';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
const bad = () => new ValidateException('扫码上传请求无效');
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
  return jsonOk(c, await acceptScanImage(c.get('container'), c.env, ticket, () => prepareAdminImage(c.env, c.req.raw, 'scan')));
}
