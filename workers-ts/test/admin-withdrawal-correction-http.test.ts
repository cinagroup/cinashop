import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { WITHDRAWAL_APPLICATION_NOTICE_SQL } from '@/migrations/withdrawalApplicationNotice';
import { WITHDRAWAL_EFFECTS_SQL } from '@/migrations/withdrawalEffects';
import { systemMessage, capitalFlow, orderNotificationDelivery, systemAttachment, systemConfig, systemLog, systemRole, user, userBrokerage, userExtract, storeOrderOutbox } from '@/models/schema';
import { UserWithdrawalService } from '@/services/user/UserWithdrawalService';
import { createToken, md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const grant = 'extract_correction.manage', full = 'extract.manage,' + grant;
const base = '/adminapi/finance/extract/', endpoint = '/api/extract/cash?view=withdrawal_correction';
const input = { extractType: 'bank', extractPrice: '10.00', realName: '张某', extractNumber: '1234567890123456',
  bankName: '甲银行', bankAddress: '甲支行', requestKey: 'original-request-123456' };
const details = { real_name: '张小某', extract_number: '2345678901234567', bank_name: '乙银行', bank_address: '乙支行', qrcode_url: '' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>, owner: string, other: string, service: UserWithdrawalService, id: number, request: string;
beforeAll(async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Error('unexpected network')));
  f = await adminLegacyHttp([user, userBrokerage, userExtract, systemConfig, systemLog, systemAttachment, storeOrderOutbox, capitalFlow, orderNotificationDelivery, systemMessage],
    [full, grant, 'extract.manage', 'extract.view', '728', full + ',728', full + ',order.view']);
  session.mockReturnValue(f.session);
  await f.exec(WITHDRAWAL_EFFECTS_SQL);
  await f.exec(WITHDRAWAL_APPLICATION_NOTICE_SQL);
  await f.exec('CREATE UNIQUE INDEX correction_outbox_key ON store_order_outbox(event_key)');
  service = new UserWithdrawalService(f.session.container);
  owner = 'Bearer ' + (await createToken(7,'api',md5('test'),f.env.APP_KEY)).token;
  other = 'Bearer ' + (await createToken(8,'api',md5('test'),f.env.APP_KEY)).token;
}, 30000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.unstubAllGlobals(); await f?.close(); }
});
beforeEach(async () => {
  await f.exec('TRUNCATE "user", user_brokerage, user_extract, system_config, system_log, system_attachment, store_order_outbox, capital_flow RESTART IDENTITY');
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(user).values([7,8].map(uid => ({ uid, pwd: 'test', brokeragePrice: '100.00' })));
  await f.db.insert(systemConfig).values(Object.entries({ user_extract_min_price: '1.00', user_extract_max_price: '999.00',
    withdraw_fee: '2.5', brokerage_type: '0', user_extract_bank: '甲银行\n乙银行' }).map(([menuName,value]) => ({menuName,value})));
  id = (await service.apply(7, input, true)).id;
  request = crypto.randomUUID();
});
const state = async () => ({
  accounts: await f.db.select().from(user).orderBy(user.uid), debit: await f.db.select().from(userBrokerage),
  events: await f.db.select().from(storeOrderOutbox), logs: await f.db.select().from(systemLog),
  rows: await f.db.select().from(userExtract).orderBy(userExtract.id),
});
async function issue(changes = {}, bearer = owner) {
  const res = await f.request(endpoint, null, 'POST', JSON.stringify({ id, confirmed: true,
    request_id: input.requestKey, details, ...changes }), { Authorization: bearer });
  return res.json<{status:number; data:{confirmation:string}}>();
}
async function admin(body?: unknown, mode = 'preview', role: string | null = full, headers = {}) {
  const res = body === undefined ? await f.request(base + id + '/edit', role) :
    await f.request(base + id, role, 'PUT', typeof body === 'string' ? body : JSON.stringify(body),
      { 'X-Admin-Confirmed': 'extract-correction-' + mode, 'Idempotency-Key': request, ...headers });
  expect(res.headers.get('Cache-Control')).toContain('no-store');
  const result = await res.json<{status:number;data:{approval:string;revision:string;proposed:typeof details}}>();
  expect(JSON.stringify(result)).not.toContain(input.requestKey);
  return result;
}
async function approved(changes = {}) {
  const form = await admin(), consent = await issue(changes);
  expect(form).toMatchObject({ status: 200, data: { id, current: { qrcode_url: '' }, method: 'PUT', action: 'finance/extract/' + id } });
  expect(consent).toMatchObject({ status: 200, data: { owner_uid: 7, id } });
  expect(JSON.stringify(consent)).not.toMatch(/张|23456789|original-request/);
  const draft = { revision: form.data.revision, confirmation: consent.data.confirmation };
  const preview = await admin(draft);
  expect(preview).toMatchObject({ status: 200, data: { id, request_id: request } });
  return { ...draft, approval: preview.data.approval };
}

it('binds the exact applicant, supports preview, immutable application replay and a separate correction receipt', async () => {
  const before = await state();
  const command = await approved();
  expect(await state()).toEqual(before);
  expect(await admin(command, 'save')).toMatchObject({ status: 200, data: { committed: true, replayed: false } });
  expect(await admin(command, 'save')).toMatchObject({ status: 200, data: { committed: true, replayed: true } });
  expect(await service.apply(7, input, true)).toEqual({ id });
  await expect(service.apply(7, { ...input, extractNumber: details.extract_number }, true)).rejects.toThrow(/同一请求/);
  const after = await state();
  expect(after.logs).toHaveLength(1);
  expect(JSON.stringify(after.logs)).not.toMatch(/23456789|银行|张|original-request/);
  expect(JSON.stringify(after.logs)).not.toContain(command.confirmation);
  expect(after).toEqual({ ...before, logs: after.logs, rows: [{ ...before.rows[0], realName: details.real_name,
    bankCode: details.extract_number, extractNumber: details.extract_number, bankName: details.bank_name, bankAddress: details.bank_address }] });
  request = crypto.randomUUID();
  expect((await admin(command, 'save')).status).toBe(409);
});
it('rejects cross-owner, malformed, unconfirmed and mixed-channel changes and grants no menu fallback', async () => {
  const before = await state();
  expect((await issue({}, other)).status).not.toBe(200);
  for (const bad of [{ confirmed: false }, { request_id: 'invalid-request-1234' }, { uid: 8 }, { extract_price: '11' },
    { details: { ...details, qrcode_url: '/api/assets/1' } }, { details: { ...details, bank_name: '其他' } },
    { details: { ...details, extract_number: 'xxx' } }]) expect((await issue(bad)).status).not.toBe(200);
  const command = await approved();
  for (const role of [null, 'extract.view','extract.manage',grant,'728',full + ',728','customer']) {
    expect((await admin(undefined, 'preview', role)).status).not.toBe(200);
    expect((await admin(command,'save',role)).status).not.toBe(200);
  }
  for (const extra of [{ status: 1 }, { bank_code: 'x' }, { confirmation: 'f'.repeat(70) }, { approval: 'a'.repeat(64) }])
    expect((await admin({ ...command, ...extra }, 'save')).status).not.toBe(200);
  expect((await admin(command, 'save', full + ',order.view')).status).not.toBe(200);
  expect((await admin(command, 'save', full, { Origin:'https://foreign.example.com' })).status).not.toBe(200);
  expect(await state()).toEqual(before);
});
it.each(['review','edit','debit','revocation','expiry','password'])('stops after %s without any financial side effect', async change => {
  const command = await approved();
  if (change === 'review') await f.db.update(userExtract).set({ status: 1 });
  if (change === 'edit') await f.exec('UPDATE user_extract SET mark=mark');
  if (change === 'debit') await f.db.update(userBrokerage).set({ number: '9.99' });
  if (change === 'revocation') await f.db.update(systemRole).set({ rules: 'extract.manage' }).where(eq(systemRole.id,8100));
  if (change === 'password') await f.db.update(user).set({ pwd: 'changed' });
  const before = await state();
  const clock = change === 'expiry' ? vi.spyOn(Date,'now').mockReturnValue(Date.now() + 601000) : undefined;
  try {
    expect((await admin(command,'save')).status).not.toBe(200);
    expect(await state()).toEqual(before);
  } finally { clock?.mockRestore(); }
});
it('rolls back the edit if the audit write changes the application', async () => {
  const command = await approved(), before = await state();
  await f.exec(`CREATE FUNCTION drift_extract() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    UPDATE user_extract SET extract_price='2.00'; RETURN NEW; END $$;
    CREATE TRIGGER drift_extract AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION drift_extract();`);
  try {
    expect((await admin(command,'save')).status).toBe(409);
    expect(await state()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER drift_extract ON system_log; DROP FUNCTION drift_extract()'); }
});
it.each(['alipay','weixin'])('checks live %s manual mode and the exact owner and version of the replacement image', async channel => {
  await f.db.insert(systemAttachment).values([1,2,3].map(attId => ({
    attId, type: 3, relationId: attId === 3 ? 8 : 7, moduleType: 3, fileType: 1, imageType: 8,
    attDir: '/api/assets/' + attId, name: 'attachments/user/7/' + attId + '.png', attType: 'image/png',
  })));
  const request_id = 'other-request-id-123';
  id = (await service.apply(7, { ...input, requestKey: request_id, bankName: '', bankAddress: '',
    extractType: channel, extractNumber: 'old-handle', qrcodeUrl: '/api/assets/1' }, true)).id;
  const next = { real_name: '某人', extract_number: 'new-handle', bank_name: '', bank_address: '', qrcode_url: '/api/assets/2' };
  expect((await issue({request_id,details:{...next,qrcode_url:'/api/assets/3'}})).status).not.toBe(200);
  const command = await approved({request_id,details:next});
  await f.exec("UPDATE system_attachment SET att_type='image/png' WHERE att_id=2");
  expect((await admin(command,'save')).status).not.toBe(200);
  const valid = await approved({request_id,details:next});
  expect((await admin(valid,'save')).status).toBe(200);
  expect((await state()).rows[1]).toMatchObject({ qrcodeUrl: next.qrcode_url, extractNumber: next.extract_number,
    [channel === 'weixin' ? 'wechat' : 'alipayCode']: next.extract_number });
  if (channel === 'weixin') {
    await f.db.update(systemConfig).set({ value: '1' }).where(eq(systemConfig.menuName,'brokerage_type'));
    expect((await admin()).status).not.toBe(200);
  }
});

it.each([['legacy',1],['modern',1],['legacy',2],['modern',2]] as const)(
  'blocks %s decision %s from a list opened before correction', async (kind, status) => {
  const version = async () => {
    const res = await f.request('/adminapi/extract/list',full);
    const json = await res.json<{data:{list:{id:number;reviewVersion:string}[]}}>();
    return json.data.list.find(row => row.id === id)!.reviewVersion;
  };
  const decide = async (reviewVersion?: string, role = full) => {
    const legacy = kind === 'legacy';
    const res = await f.request(legacy ? base + (status === 1 ? 'adopt/' : 'refuse/') + id : '/adminapi/extract/status/' + id,
      role, legacy ? 'PUT' : 'POST', JSON.stringify({ status, reviewVersion, fail_msg: status === 2 ? '资料不符' : undefined }));
    return res.json<{status:number}>();
  };
  const stale = await version();
  expect((await admin(await approved(), 'save')).status).toBe(200);
  const before = await state();
  expect((await decide(stale)).status).toBe(409);
  expect(stale).toMatch(/^[a-f0-9]{64}$/);
  expect((await decide()).status).toBe(409);
  const fresh = await version();
  expect(fresh).not.toEqual(stale);
  expect((await decide(fresh, 'extract.manage')).status).toBe(409);
  expect(await state()).toEqual(before);
  expect(await f.db.select().from(capitalFlow)).toEqual([]);
  expect((await decide(fresh)).status).toBe(200);
  const after = await state();
  expect(after.rows[0]).toMatchObject({status:status === 1 ? 1 : -1, realName:details.real_name});
  expect((await decide(fresh)).status).toBe(200);
  expect(await state()).toEqual(after);
  expect(await f.db.select().from(capitalFlow)).toHaveLength(status === 1 ? 1 : 0);
  expect(after.debit.filter(row => row.type === 'extract_fail')).toHaveLength(status === 1 ? 0 : 1);
  expect(after.accounts[0].brokeragePrice).toBe(status === 1 ? '90.00' : '100.00');
});
