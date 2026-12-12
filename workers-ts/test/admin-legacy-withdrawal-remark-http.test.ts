import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { capitalFlow, orderNotificationDelivery, storeOrderOutbox, systemAttachment, systemLog, systemMenus, systemRole,
  user, userBrokerage, userExtract, userMoney, userRecharge } from '@/models/schema';
import { AdminLegacyWithdrawalRemarkService } from '@/services/admin/AdminLegacyWithdrawalRemarkService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { UserWithdrawalService } from '@/services/user/UserWithdrawalService';
import { V2UserCompatibilityService } from '@/services/user/V2UserCompatibilityService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/finance/extract/remark/', manage = 'extract.manage', read = 'extract.view';
const other = 'bill.view,supplier_extract.manage,commission.view,order.manage', manager2 = 'extract.manage,commission.view';
const numeric = '6101,6102,6103,6104,6105', previous = '6106', roles = [manage, read, other, manager2, numeric, previous];
const key = crypto.randomUUID(), ownerPwd = md5(crypto.randomUUID()), requestKey = crypto.randomUUID();
const scoped = [user, userBrokerage, userMoney, userRecharge, capitalFlow, storeOrderOutbox, orderNotificationDelivery, systemAttachment];
const created = 1700000000, generated = '提现方式: bank', privateText = 'private-unknown-source';
const forbidden = [vi.spyOn(UserWithdrawalService.prototype, 'apply'), vi.spyOn(UserWithdrawalService.prototype, 'review')];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let bearer: string;
type Form = { method: string; action: string; rules: { field: string; value: string }[] };
type ResponseBody = { status: number; msg: string; data: Form };

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external calls'));
  f = await adminLegacyHttp([...scoped, userExtract, systemLog], roles, key);
  session.mockReturnValue(f.session);
  bearer = 'Bearer ' + (await createToken(7, 'api', md5(ownerPwd), key)).token;
  await f.db.insert(systemMenus).values([
    { id: 6101, authType: 2, apiUrl: base + '<id>', methods: 'GET' },
    { id: 6102, authType: 2, apiUrl: base + '11', methods: 'PUT' },
    { id: 6103, authType: 2, apiUrl: base + ':id', methods: 'GET' },
    { id: 6104, authType: 2, apiUrl: 'finance/extract/remark/<id>', methods: 'PUT' },
    { id: 6105, authType: 1, menuPath: '/admin/finance/user_extract/index', uniqueAuth: 'finance-user_extract' },
    { id: 6106, authType: 2, apiUrl: 'extract/status/11', methods: 'POST' },
  ]);
  await f.db.insert(user).values({ uid: 7, nickname: '申请用户', pwd: ownerPwd, brokeragePrice: '10.00' });
  await f.db.insert(userBrokerage).values([
    { uid: 7, pm: 0, linkId: '12', number: '7.50', type: 'extract', status: 1, mark: '原始提现流水' },
    { uid: 7, pm: 1, linkId: '12', number: '7.50', type: 'extract_fail', status: 1, mark: '原始退回流水' },
  ]);
}, 30000);

beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.exec('TRUNCATE user_extract,system_log');
  const entry = { uid: 7, addTime: created, status: 0, extractPrice: '7.00', extractFee: '0.50', balance: '17.50',
    extractType: 'bank', bankCode: 'private-bank', extractNumber: 'private-number', wechat: 'private-wechat',
    realName: 'private-payee', qrcodeUrl: '/api/assets/19?token=private' };
  await f.db.insert(userExtract).values([
    { ...entry, id: 10, status: 1, extractType: 'balance', extractFee: '0.00' },
    { ...entry, id: 11, mark: generated, requestKey: 'private-intent-key-11', requestHash: 'a'.repeat(64) },
    { ...entry, id: 12, status: -1, failMsg: '仅对申请人显示的拒绝原因', failTime: created + 60, requestKey, requestHash: 'b'.repeat(64) },
    { ...entry, id: 13, extractType: 'weixin', mark: '提现方式: weixin' },
    { ...entry, id: 14, extractType: 'alipay', status: 1 }, { ...entry, id: 15, mark: privateText },
    { ...entry, id: 16, status: 7 }, { ...entry, id: 17, extractType: 'unsupported' }, { ...entry, id: 18, uid: 0 },
    { ...entry, id: 19, extractPrice: '0.00' }, { ...entry, id: 20, extractFee: '-1.00' },
    { ...entry, id: 21, mark: '提现方式: alipay' }, { ...entry, id: 22, extractType: 'balance' },
  ]);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  for (const spy of forbidden) expect(spy).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); }, 30000);

async function snapshot() {
  return {
    funds: await Promise.all(scoped.map(table => f.db.select().from(table))),
    requests: await f.db.select().from(userExtract).orderBy(userExtract.id),
    logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
  };
}
async function call(id: number | string, role: string | null = manage, body?: unknown, headers?: Record<string, string>) {
  const res = await f.request(base + id, role, body === undefined ? 'GET' : 'PUT',
    typeof body === 'string' ? body : JSON.stringify(body), headers);
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  const result = await res.json() as ResponseBody;
  if (result.status === 409) expect(res.status).toBe(409);
  expect(JSON.stringify(result)).not.toMatch(/private-|request_hash|requestKey|qrcode|fail_msg|拒绝原因|仅对申请人|constraint|INSERT |UPDATE |SELECT /iu);
  return result;
}
async function form(id: number, role = manage) {
  const reply = await call(id, role);
  expect(reply.status, reply.msg).toBe(200);
  expect(reply.data).toMatchObject({ method: 'PUT', action: 'finance/extract/remark/' + id, rules: [
    { field: 'mark', type: 'input' }, { field: 'revision', type: 'hidden', value: expect.stringMatching(/^[0-9a-f]{64}$/u) },
  ] });
  return Object.fromEntries(reply.data.rules.map(rule => [rule.field, rule.value]));
}

it('requires real extract management on the canonical admin mount and preserves existing review authorization', async () => {
  const auth = new AdminPermissionService(f.session.container);
  expect(await auth.resolveRulePermissionKeys(numeric)).toEqual([]);
  expect((await auth.resolveRulePermissionKeys(previous)).sort()).toEqual(['extract.manage', 'extract.view']);
  for (const id of [':id', '11']) {
    for (const verb of ['GET', 'HEAD', 'PUT']) expect(requiredAdminPermission(verb, base + id)).toBe(manage);
    for (const verb of ['POST', 'PATCH', 'DELETE']) expect(requiredAdminPermission(verb, base + id)).toBeNull();
  }
  for (const role of [null, 'customer', read, other, numeric]) {
    const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    for (const body of [undefined, {}]) expect(await call(11, role, body)).toMatchObject({ status, data: null });
  }
  expect(session).not.toHaveBeenCalled();
  expect((await f.request('/api/admin/finance/extract/remark/11', manage)).status).toBe(404);
  expect((await form(11, previous)).mark).toBe(generated);
});

it('does not read or replace unattributed history, invalid records or another channel’s generated default', async () => {
  const before = await snapshot();
  for (const id of [15, 21]) {
    expect(await call(id)).toMatchObject({ status: 409, data: null });
    expect(await call(id, manage, { revision: '1'.repeat(64), mark: '不能覆盖' })).toMatchObject({ status: 409, data: null });
  }
  for (const id of [16, 17, 18, 19, 20, 22, 999]) expect(await call(id)).toMatchObject({ status: 404, data: null });
  for (const id of [10, 11, 12, 13, 14]) {
    const draft = await form(id);
    expect(draft.mark).toBe(id === 11 ? generated : id === 13 ? '提现方式: weixin' : '');
    const head = await f.request(base + id, manage, 'HEAD');
    expect(head.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await head.text()).toBe('');
  }
  expect(await snapshot()).toEqual(before);
});

it('rejects forged fields, actor or target overrides, malformed JSON and noncanonical IDs without side effects', async () => {
  const before = await snapshot(), { revision } = await form(11), valid = { mark: '备注', revision };
  for (const suffix of ['0', '011', '%31%31', '2147483648', '11?status=1', '11?x=%ff', '11?key=1&key=2']) {
    for (const body of [undefined, valid]) expect(await call(suffix, manage, body)).toMatchObject({ status: 400, data: null });
  }
  for (const extra of ['status', 'uid', 'fail_msg', 'bank_code', 'extract_price', 'qrcode_url', 'admin_id', 'remark', 'expected_mark', 'request_key'])
    expect((await call(11, manage, { ...valid, [extra]: '1' })).status).toBe(400);
  for (const mark of [0, null, [], {}, '', '   ', 'a\n', '\ud800', '字'.repeat(513), '提现方式: balance', 'https://x.test/secret', '<b>备注</b>'])
    expect((await call(11, manage, { revision, mark })).status).toBe(400);
  for (const bad of [{ mark: valid.mark }, { revision }, { ...valid, revision: 'X'.repeat(64) }, '{"mark":"a","mark":"b"}', '{', '[]', ' '.repeat(4097)])
    expect((await call(11, manage, bad)).status).toBe(400);
  expect((await call(11, manage, valid, { 'Content-Type': 'text/plain' })).status).toBe(400);
  expect((await call(11, manage, valid, { 'Content-Encoding': 'gzip' })).status).toBe(400);
  const framed = await f.request(base + '11', manage, 'GET', undefined, { 'Content-Length': '1' });
  expect(await framed.json()).toMatchObject({ status: 400, data: null });
  expect(await snapshot()).toEqual(before);
});

it('edits only mark, signs a content-free audit entry and permits only an exact replay while its result is current', async () => {
  const before = await snapshot(), draft = await form(11), command = { ...draft, mark: '  内部核对完成  ' };
  expect(await call(11, manage, draft)).toMatchObject({ status: 200, data: null });
  expect(await snapshot()).toEqual(before);
  for (const [id, actor] of [[12, manage], [11, manager2]] as const)
    expect(await call(id, actor, command)).toMatchObject({ status: 409, data: null });
  expect(await call(11, manage, command)).toEqual({ status: 200, data: null, msg: '备注已保存' });
  const after = await snapshot();
  expect(after.funds).toEqual(before.funds);
  expect(after.requests).toEqual(before.requests.map(row => row.id === 11 ? { ...row, mark: command.mark.trim() } : row));
  expect(after.logs).toMatchObject([{ type: 'extract_remark', path: base + '11', method: 'PUT', adminId: 8100,
    action: expect.stringMatching(/^extract\.remark;id=11;command=[0-9a-f]{64};proof=[0-9a-f]{64}$/u) }]);
  expect(JSON.stringify(after.logs)).not.toMatch(/内部|private-|提现方式|资料/u);
  expect((await form(11, manager2)).mark).toBe(command.mark.trim());
  expect(await call(11, manage, command)).toMatchObject({ status: 200, data: null });
  expect((await call(11, manager2, command)).status).toBe(409);
  expect((await call(11, manage, { ...command, mark: '冲突' })).status).toBe(409);
  expect(await snapshot()).toEqual(after);
  const next = { ...await form(11), mark: '字'.repeat(512) };
  expect((await call(11, manage, next)).status).toBe(200);
  expect((await form(11)).mark).toBe(next.mark);
  expect((await call(11, manage, command)).status).toBe(409);
  expect((await snapshot()).logs).toHaveLength(2);
});

it('keeps the authenticated app receipt, rejection reason and legacy withdrawal ledgers unchanged', async () => {
  const api = async () => {
    const auth = { Authorization: bearer };
    const receipt = await f.request('/api/extract/records?view=withdrawal_receipt&request_id=' + requestKey, null, 'GET', undefined, auth);
    const ledger = await f.request('/api/v2/user/money_list/4?view=distribution_ledger', null, 'POST', '{}', auth);
    const legacy = new V2UserCompatibilityService(f.session.container);
    return { receipt: await receipt.json(), ledger: await ledger.json(), brokerage: await legacy.brokerageList(7, {}),
      extracts: await legacy.extractList(7, {}) };
  };
  const before = await api();
  expect(before.receipt).toMatchObject({ status: 200, data: { owner_uid: 7, found: true,
    receipt: { id: 12, status: -1, gross_amount: '7.50', withdrawal_message: '仅对申请人显示的拒绝原因' } } });
  expect(before.ledger).toMatchObject({ status: 200, data: { mode: 'withdrawal', count: 2, list: [
    { withdrawal_message: '仅对申请人显示的拒绝原因' }, { withdrawal_message: '仅对申请人显示的拒绝原因' },
  ] } });
  const note = '后台复查勿对外展示';
  expect((await call(12, manage, { ...await form(12), mark: note })).status).toBe(200);
  expect((await form(12)).mark).toBe(note);
  const after = await api();
  expect(after).toEqual(before);
  expect(JSON.stringify(after)).not.toContain(note);
});

it('uses row versions distinct from directory media, detects ABA and rechecks a later review before allowing a new edit', async () => {
  const draft = await form(11);
  const directory = await f.request('/adminapi/finance/extract?keyword=11', manage);
  const page = await directory.json<{ status: number; data: { list: { id: number; revision: string }[] } }>();
  expect(page.status).toBe(200);
  const media = page.data.list.find(row => row.id === 11)!.revision;
  expect(media).not.toBe(draft.revision);
  expect((await call(11, manage, { revision: media, mark: '错用媒体版本' })).status).toBe(409);
  await f.exec('UPDATE user_extract SET mark=mark WHERE id=11');
  expect((await call(11, manage, { ...draft, mark: '旧版本' })).status).toBe(409);
  const command = { ...await form(11), mark: '核对' };
  expect((await call(11, manage, command)).status).toBe(200);
  const prior = await form(11);
  await f.exec('UPDATE user_extract SET status=1 WHERE id=11');
  expect((await call(11, manage, command)).status).toBe(409);
  expect((await call(11, manage, { ...prior, mark: '审核前' })).status).toBe(409);
  const latest = await form(11);
  expect(latest.mark).toBe(command.mark);
  expect((await call(11, manage, { ...latest, mark: '审核后' })).status).toBe(200);
  expect((await snapshot()).requests.find(row => row.id === 11)).toMatchObject({ status: 1, mark: '审核后' });
});

it('denies access if the live role loses management before the read or write transaction', async () => {
  const body = { ...await form(11), mark: '已撤权' }, before = await snapshot();
  const prototype = AdminLegacyWithdrawalRemarkService.prototype;
  const revoke = () => f.db.update(systemRole).set({ rules: read }).where(eq(systemRole.id, 8100));
  const originalRead = prototype.form, originalSave = prototype.save;
  const reader = vi.spyOn(prototype, 'form').mockImplementationOnce(async function (this: AdminLegacyWithdrawalRemarkService, id) {
    await revoke(); return originalRead.call(this, id);
  });
  const writer = vi.spyOn(prototype, 'save').mockImplementationOnce(async function (this: AdminLegacyWithdrawalRemarkService, id, value) {
    await revoke(); return originalSave.call(this, id, value);
  });
  try {
    for (const input of [undefined, body]) {
      expect(await call(11, manage, input)).toMatchObject({ status: 400011, data: null });
      await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
    }
    expect(await snapshot()).toEqual(before);
  } finally {
    reader.mockRestore(); writer.mockRestore();
    await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
  }
});

it('refuses to trust a modified note or audit and never exposes those replacement values', async () => {
  const note = '已核实';
  expect((await call(13, manage, { ...await form(13), mark: note })).status).toBe(200);
  const old = await form(13);
  await f.db.update(userExtract).set({ mark: privateText }).where(eq(userExtract.id, 13));
  expect((await call(13)).status).toBe(409);
  expect((await call(13, manage, { ...old, mark: '覆盖' })).status).toBe(409);
  await f.db.update(userExtract).set({ mark: note }).where(eq(userExtract.id, 13));
  await f.db.update(systemLog).set({ adminId: 8101 });
  expect((await call(13)).status).toBe(409);
  expect((await snapshot()).logs).toHaveLength(1);
});

it('rolls back on audit failure, a financial field rewrite, deferred drift or in-transaction role loss', async () => {
  const body = { ...await form(11), mark: '事务回滚' }, before = await snapshot();
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_note CHECK (type <> 'extract_remark')");
  try {
    expect(await call(11, manage, body)).toMatchObject({ status: 500, data: null });
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_note'); }
  for (const [change, code] of [
    ["UPDATE user_extract SET extract_price='9.00' WHERE id=11", 409],
    ["UPDATE user_extract SET mark='private-replacement' WHERE id=11", 409],
    ["UPDATE system_log SET action='private-forged' WHERE id=NEW.id", 409],
    ["UPDATE system_role SET rules='extract.view' WHERE id=8100", 400011],
  ] as const) {
    await f.exec(`CREATE FUNCTION fixture_note_shift() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN ${change}; RETURN NEW; END $$;
      CREATE CONSTRAINT TRIGGER check_note AFTER INSERT ON system_log DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION fixture_note_shift()`);
    try {
      expect(await call(11, manage, body)).toMatchObject({ status: code, data: null });
      expect(await snapshot()).toEqual(before);
    } finally {
      await f.exec('DROP TRIGGER check_note ON system_log; DROP FUNCTION fixture_note_shift()');
    }
  }
  expect((await call(11, manage, body)).status).toBe(200);
});
