import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { agreement, systemAttachment, systemLog, systemMenus } from '@/models/schema';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const get = '/adminapi/user/member/agreement', post = '/adminapi/user/member_agreement/save/';
const view = 'paid_membership.view', manage = 'paid_membership.manage';
const other = 'user.manage,config.manage', numeric = '32151,32152';
const fields = { title: '会员协议', content: '<p>测试条款</p>', sort: 4, status: 1 };
const unrelated = { id: 101, ...fields, type: 2, title: '其他协议', addTime: 44 };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([agreement, systemAttachment, systemLog], [view, manage, other, numeric]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 32151, apiUrl: post + ':id', methods: 'POST', authType: 2 },
    { id: 32152, apiUrl: post + '1', methods: 'POST', authType: 2 },
  ]);
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.exec('TRUNCATE agreement, system_log RESTART IDENTITY');
  await f.db.insert(agreement).values(unrelated);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function read() {
  const response = await f.request(get, view);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  const revision = response.headers.get('X-Admin-Revision');
  const body = await response.json() as { status: number; msg: string; data: typeof agreement.$inferSelect | null };
  expect(body.status, body.msg).toBe(200);
  expect(revision).toMatch(/^[a-f0-9]{64}$/u);
  return { ...body, revision: revision! };
}
async function save(id: string | number, revision: string, data: unknown = fields, role: string | null = manage) {
  const response = await f.request(post + id, role, 'POST', typeof data === 'string' ? data : JSON.stringify(data),
    { 'X-Admin-Revision': revision });
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  const body = await response.json() as { status: number; msg: string; data: { id: number } | null };
  return { ...body, revision: response.headers.get('X-Admin-Revision') };
}
it('creates once, updates only the bound agreement, and preserves the historical GET payload', async () => {
  const empty = await read();
  expect(empty.data).toBeNull();
  const first = await save(0, empty.revision, { ...fields, id: 0 });
  expect(first.status, first.msg).toBe(200);
  expect(first.data).toEqual({ id: 1 });
  const original = await read();
  expect(first.revision).toBe(original.revision);
  expect(original.data).toEqual({ ...fields, id: 1, type: 1, addTime: expect.any(Number) });
  for (const [id, version] of [[0, empty.revision], [101, original.revision], [1, empty.revision]] as const)
    expect((await save(id, version)).status).toBe(409);
  const updated = await save(1, original.revision, { id: '1', ...fields, status: 0, content: '<p>第二版</p>' });
  expect(updated.status, updated.msg).toBe(200);
  expect(updated.revision).not.toBe(first.revision);
  expect(await read()).toMatchObject({ data: { ...original.data, status: 0, content: '<p>第二版</p>' }, revision: updated.revision });
  expect((await save(1, original.revision)).status).toBe(409);
  const rows = await f.db.select().from(agreement);
  expect(rows).toHaveLength(2); expect(rows).toContainEqual(unrelated);
  const logs = await f.db.select().from(systemLog);
  expect(logs.map(log => log.path)).toEqual([post + 0, post + 1]);
  expect(JSON.stringify(logs)).not.toMatch(/测试条款|第二版|会员协议/u);
});
it('rejects view-only, unrelated, numeric API grants, missing credentials and malformed paths', async () => {
  const { revision } = await read();
  for (const role of [view, numeric, other]) expect((await save(0, revision, fields, role)).status).toBe(400011);
  for (const role of [null, 'customer']) expect((await save(0, revision, fields, role)).status).not.toBe(200);
  for (const id of ['-1', '00', '2147483648', '%30', '0?a=1']) expect((await save(id, revision)).status, id).toBe(400);
  expect((await save(0, '')).status).toBe(400);
  expect(await f.db.select().from(agreement)).toEqual([unrelated]);
  expect(await f.db.select().from(systemLog)).toEqual([]);
});
it('rejects ambiguous fields, unsafe or unapproved media and non-canonical terms without rewriting them', async () => {
  const { revision } = await read();
  for (const patch of [{ title: '  ' }, { id: 1 }, { type: 2 }, { addTime: 1 }, { status: true }, { sort: 1.2 },
    { content: '' }, { content: '<script>alert(1)</script>' }, { content: '<p onclick="x()">click</p>' },
    { content: '<img src="/api/attachment/8765">' }, { content: '<img src="javascript:alert(1)">' }]) {
    const result = await save(0, revision, { ...fields, ...patch });
    expect(result.status, JSON.stringify(patch)).toBe(400);
  }
  expect((await save(0, revision, '{"sort":0,' + JSON.stringify(fields).slice(1))).status).toBe(400);
  expect(await f.db.select().from(agreement)).toEqual([unrelated]);
  expect(await f.db.select().from(systemLog)).toEqual([]);
});
it('refuses an ambiguous singleton even if the latest row matches the revision', async () => {
  await f.db.insert(agreement).values([{ id: 44, type: 1, ...fields }, { id: 45, type: 1, ...fields }]);
  const latest = await read();
  expect(latest.data?.id).toBe(45);
  expect((await save(45, latest.revision)).status).toBe(409);
  expect(await f.db.select().from(systemLog)).toEqual([]);
});
it('rolls back the agreement when the audit insert fails', async () => {
  const { revision } = await read();
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT fixture_failure CHECK (type <> 'membership_agreement') NOT VALID");
  try {
    const result = await save(0, revision);
    expect(result.status).toBe(500);
    expect(result.msg).not.toMatch(/fixture_failure|system_log|测试条款/u);
    expect(await f.db.select().from(agreement)).toEqual([unrelated]);
    expect(await f.db.select().from(systemLog)).toEqual([]);
  } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT fixture_failure'); }
});
