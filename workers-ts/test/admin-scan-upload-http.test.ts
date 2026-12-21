import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { legacyCache as cache, systemAdmin, systemAttachment as image, systemAttachmentCategory as category,
  systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const grant = 'attachment_scan.manage', manage = 'attachment.manage', author = grant + ',' + manage;
const branch = author + ',order.view', merchant = author + ',user.view', other = author + ',config.view';
const root = '/adminapi/file/', qr = root + 'scan/qrcode', remove = root + 'remove/qrcode';
const upload = root + 'scan/upload', list = root + 'scan/image/list/', origin = 'https://admin.example.test';
const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64'));
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const put = vi.fn(async (_name: string, input: ReadableStream) => ({ size: (await new Response(input).arrayBuffer()).byteLength }));
const cleanup = vi.fn(async (_name: string) => {});
const info = vi.fn(async () => ({ width: 1, height: 1 }));
const output = vi.fn(async () => ({ response: () => new Response(png, { headers: { 'content-type': 'image/png' } }) }));
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external requests'));
  f = await adminLegacyHttp([cache, image, category, systemLog],
    [author, branch, merchant, other, grant, manage, grant + ',attachment.view', manage + ',8721']);
  open.mockReturnValue(f.session);
  Object.assign(f.env, { ADMIN_SCAN_ORIGIN: origin, ASSETS_BUCKET: { put, delete: cleanup }, IMAGES: { info, input: () => ({ output }) } });
  await f.db.update(systemAdmin).set({ divisionId: 8 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 8 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ type: 1, authType: 2, access: 1, id: 8721, methods: 'GET', uniqueAuth: grant, apiUrl: qr });
  await f.db.insert(category).values([{ id: 6 }, { id: 7, type: 4, relationId: 8 }, { id: 8, fileType: 2 }]);
}, 30000);
beforeEach(async () => {
  vi.clearAllMocks();
  await f.db.delete(cache);
  await f.db.delete(image);
  await f.db.delete(systemLog);
  await f.db.update(systemRole).set({ rules: author }).where(eq(systemRole.id, 8100));
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function result(r: Response) {
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  const text = await r.text();
  expect(text).not.toMatch(/system_admin|system_log|system_role|synthetic-|attachments\/admin|session|binding|Bearer|SQL/iu);
  const body = JSON.parse(text);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}
async function get(url: string, role: string | null = author, headers?: Record<string, string>) {
  return result(await f.request(url, role, 'GET', undefined, headers));
}
const issue = (pid = 6, role: string | null = author) =>
  get(qr + '?pid=' + pid, role, { 'X-Admin-Confirmed': 'scan-upload:' + pid });
const revoke = (scan: string, role = author) =>
  get(remove, role, { 'X-Admin-Confirmed': 'scan-revoke:' + scan, 'X-Scan-Token': scan });
const phone = async (ticket: string, bytes = png, extra: Record<string, string> = {}) =>
  result(await f.request(upload, null, 'POST', bytes, { Origin: origin, 'Content-Type': 'image/png', 'X-Scan-Ticket': ticket, ...extra }));
async function begin() {
  const body = await issue();
  expect(body.status, body.msg).toBe(200);
  const url = new URL(body.data.url);
  expect(url.origin + url.pathname).toBe(origin + '/scan-upload.html');
  expect(url.search).toBe('');
  expect(body.data.qrcode).toMatch(/^data:image\/svg\+xml;base64,/u);
  expect(body.data.scan_token).toMatch(/^[0-9a-f]{32}$/u);
  expect(body.data.expires_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 300);
  return { scan: String(body.data.scan_token), ticket: url.hash.slice(1) };
}

it('binds only exact operator requests to an independent direct grant and explicit confirmation', async () => {
  for (const path of [qr, remove, list + ':scan_token', list + 'a'.repeat(32)]) {
    expect(requiredAdminPermission('GET', path)).toBe(grant);
    expect(requiredAdminPermission('POST', path)).toBeNull();
  }
  expect(requiredAdminPermission('POST', upload)).toBeNull();
  for (const role of [null, 'customer', branch, merchant, grant, manage, grant + ',attachment.view', manage + ',8721']) {
    const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' || role === merchant ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await issue(6, role)).status, String(role)).toBe(status);
  }
  for (const suffix of ['', '?pid=06', '?pid=1&pid=2', '?supplier_id=8', '?pid=2147483648']) expect((await get(qr + suffix)).status).toBe(400);
  for (const key of ['purpose', 'sec-purpose', 'x-store-id', 'origin', 'x-http-method-override'])
    expect((await get(qr, author, { 'X-Admin-Confirmed': 'scan-upload:0', [key]: 'bad' })).status).toBe(400);
  for (const pid of [7, 8, 9]) expect((await issue(pid)).status).toBe(404);
  expect(await f.db.select().from(cache)).toEqual([]);
});
it('registers only re-encoded images, isolates owner and category, lists private URLs and revokes the QR', async () => {
  const { scan, ticket } = await begin();
  expect((await get(list + scan)).data).toEqual({ list: [], count: 0, remaining: 9 });
  expect((await get(list + scan, other)).status).not.toBe(200);
  expect((await revoke(scan, other)).status).not.toBe(200);
  const count = open.mock.calls.length;
  expect(await phone(ticket, Uint8Array.from([...png, 11, 99]))).toMatchObject({ status: 200, data: { uploaded: true } });
  expect(open).toHaveBeenCalledTimes(count);
  const [row] = await f.db.select().from(image);
  expect(row).toMatchObject({ type: 1, relationId: 0, moduleType: 1, imageType: 8, pid: 6, fileType: 1,
    realName: 'scan.png', scanToken: scan, attDir: '/api/assets/' + row.attId });
  expect(Number(row.attSize)).toBe(png.length);
  expect(row.name).toMatch(/^attachments\/admin\/1\//u);
  await f.db.insert(image).values({ type: 1, scanToken: scan, imageType: 8, name: 'unrelated' });
  const first = (await get(list + scan)).data;
  expect(first).toStrictEqual({ count: 1, remaining: 8, list: [
    { att_id: row.attId, type: 'image/png', size: png.length, url: row.attDir, src: expect.stringContaining('signature=') },
  ] });
  expect((await phone(ticket)).status).toBe(200);
  expect((await get(list + scan)).data.count).toBe(2);
  expect((await revoke(scan)).data).toEqual({ revoked: true });
  expect((await phone(ticket)).status).not.toBe(200);
  expect((await get(list + scan)).status).not.toBe(200);
  expect(put).toHaveBeenCalledTimes(2);
  expect(await f.db.select().from(image)).toHaveLength(3);
  const log = await f.db.select().from(systemLog).orderBy(systemLog.id);
  expect(log.map(row => row.action.split(':')[0])).toEqual(['issue', 'upload', 'upload', 'revoke']);
  expect(JSON.stringify(log)).not.toContain(ticket);
});
it('refuses substituted, expired, superseded, tampered or improperly scoped credentials before uploading', async () => {
  const old = await begin();
  const { ticket, scan } = await begin();
  for (const credential of ['', scan, old.ticket, ticket.slice(0, -1), ticket + '0'])
    expect((await phone(credential)).status).toBe(ApiErrorCode.ERR_LOGIN);
  for (const key of ['origin', 'authorization', 'cookie', 'x-tenant-id', 'sec-fetch-site'])
    expect((await phone(ticket, png, { [key]: 'wrong' })).status).toBe(400);
  expect((await get(list + old.scan)).status).not.toBe(200);
  const [row] = await f.db.select().from(cache);
  expect(row.result).not.toContain(ticket);
  await f.db.update(cache).set({ result: row.result!.replace('"pid":6', '"pid":7') });
  expect((await phone(ticket)).status).toBe(ApiErrorCode.ERR_LOGIN);
  await f.db.update(cache).set({ result: row.result, expireTime: 1 });
  expect((await phone(ticket)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect(put).not.toHaveBeenCalled();
  expect(info).not.toHaveBeenCalled();
});
it('bounds file bytes and pixels before R2, and preserves retry after a rejected image', async () => {
  const invalid: Record<string, string>[] = [{ 'Content-Type': 'image/svg+xml' }, { 'Content-Length': '10485761' }, { 'Content-Length': '99' }];
  for (const headers of invalid) {
    const { ticket } = await begin();
    expect((await phone(ticket, png, headers)).status).toBe(400);
  }
  const { ticket } = await begin();
  expect((await phone(ticket, Uint8Array.from(new TextEncoder().encode('<svg onload="x"></svg>')))).status).toBe(400);
  info.mockResolvedValueOnce({ width: 8192, height: 8192 });
  expect((await phone(ticket)).status).toBe(400);
  expect(put).not.toHaveBeenCalled();
  expect((await phone(ticket)).status).toBe(200);
});
it.each(['revoked', 'role', 'busy'])('rechecks authority and exclusive claim during R2 writes (%s)', async change => {
  const { scan, ticket } = await begin();
  let nested = 0;
  put.mockImplementationOnce(async (_key, stream) => {
    const size = (await new Response(stream).arrayBuffer()).byteLength;
    if (change === 'revoked') nested = (await revoke(scan)).status;
    if (change === 'role') await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
    if (change === 'busy') nested = (await phone(ticket)).status;
    return { size };
  });
  const r = await phone(ticket);
  if (change === 'busy') {
    expect(nested).toBe(409);
    expect(r.status).toBe(200);
  } else {
    if (change === 'revoked') expect(nested).toBe(200);
    expect(r.status).toBe(change === 'revoked' ? ApiErrorCode.ERR_LOGIN : ApiErrorCode.ERR_AUTH);
    expect(cleanup).toHaveBeenCalledWith(put.mock.calls[0][0]);
    expect(await f.db.select().from(image)).toEqual([]);
  }
  expect(put).toHaveBeenCalledTimes(1);
});
it('rolls back the metadata and claim on audit failure, cleans R2 and permits retry', async () => {
  const { scan, ticket } = await begin();
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT synthetic_log_fail CHECK(method <> 'POST')");
  try {
    expect((await phone(ticket)).status).toBe(500);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(await f.db.select().from(image)).toEqual([]);
    expect((await get(list + scan)).data.count).toBe(0);
  } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT synthetic_log_fail'); }
  expect((await phone(ticket)).status).toBe(200);
});

it('checks the login bucket after a pending object write before starting the metadata transaction', async () => {
  const { ticket } = await begin();
  // Simulate a now-required session store with no valid issuer bucket. Use
  // no network even if a developer has local Redis environment variables.
  const previous = f.env.NODE_ENV;
  put.mockImplementationOnce(async (_key, stream) => {
    const size = (await new Response(stream).arrayBuffer()).byteLength;
    f.env.NODE_ENV = 'production';
    return { size };
  });
  try {
    expect((await phone(ticket)).status).toBe(503);
    expect(await f.db.select().from(image)).toEqual([]);
    expect(cleanup).toHaveBeenCalledWith(put.mock.calls[0][0]);
  } finally { f.env.NODE_ENV = previous; }
});
it('rejects a changed password or a full batch and does not reset its quota on deletion', async () => {
  const { ticket, scan } = await begin();
  for (let i = 0; i < 9; i++) expect((await phone(ticket)).status).toBe(200);
  expect((await phone(ticket)).status).toBe(409);
  await f.db.delete(image);
  expect((await get(list + scan)).data).toEqual({ list: [], count: 0, remaining: 0 });
  expect((await phone(ticket)).status).toBe(409);
  const next = await begin();
  const [admin] = await f.db.select().from(systemAdmin).where(eq(systemAdmin.id, 8100));
  try {
    await f.db.update(systemAdmin).set({ pwd: crypto.randomUUID() }).where(eq(systemAdmin.id, 8100));
    expect((await phone(next.ticket)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect(put).toHaveBeenCalledTimes(9);
  } finally { await f.db.update(systemAdmin).set({ pwd: admin.pwd }).where(eq(systemAdmin.id, 8100)); }
}, 30000);
it('refuses a post-audit metadata rewrite and rolls the whole upload back', async () => {
  const { ticket } = await begin();
  await f.exec(`CREATE FUNCTION invalidate_scan() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE system_attachment SET relation_id = 7; RETURN NEW; END $$;
    CREATE TRIGGER invalidate_scan AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION invalidate_scan()`);
  try {
    expect((await phone(ticket)).status).toBe(400);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(await f.db.select().from(image)).toEqual([]);
    expect(await f.db.select().from(systemLog)).toHaveLength(1);
  } finally { await f.exec('DROP TRIGGER invalidate_scan ON system_log; DROP FUNCTION invalidate_scan()'); }
});
