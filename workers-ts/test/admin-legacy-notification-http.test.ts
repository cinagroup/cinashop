import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { smsRecord, systemAdmin, systemRole, systemMenus, systemNotification as table } from '@/models/schema';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const root = '/adminapi/setting/notification/', index = root + 'index', info = root + 'info';
const view = 'notification.view', manage = 'notification.manage', numeric = '17671,17672';
const other = 'config.manage,order.manage,wechat_content.manage';
const sms = '/adminapi/notify/sms/temp/create', grant = 'sms_application_form.view';
const permitted = view + ',' + grant, division = permitted + ',order.view', store = permitted + ',product.view';
const records = '/adminapi/notify/sms/record', audit = 'sms_record.view', auditor = view + ',' + audit;
const branch = auditor + ',order.view', shop = auditor + ',product.view';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let rows: (typeof table.$inferSelect)[];
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No providers'));
  f = await adminLegacyHttp([table, smsRecord], [view, manage, other, numeric, permitted, division, store,
    grant, manage + ',' + grant, manage + ',17673', auditor, branch, shop, audit, manage + ',17674', manage + ',' + audit]);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8111));
  await f.db.update(systemAdmin).set({ relationId: 4 }).where(eq(systemAdmin.id, 8112));
  await f.db.insert(smsRecord).values([100, 130, 131, 132, 133, 134, 100, 999].map((resultcode, index) => ({
    id: index + 1, resultcode, addTime: index === 7 ? 0 : 1700000000 + Math.floor(index / 2),
    uid: 'HIDDEN-account', phone: '13900003456', content: 'HIDDEN-123456', addIp: '192.0.2.1',
    template: 'HIDDEN-template', recordId: 141414,
  })));
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8105));
  await f.db.update(systemAdmin).set({ relationId: 4 }).where(eq(systemAdmin.id, 8106));
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 17674, apiUrl: records, methods: 'GET', authType: 2, type: 1, access: 1, uniqueAuth: audit },
    { id: 17671, apiUrl: index, methods: 'GET', authType: 2 },
    { id: 17672, apiUrl: info, methods: 'GET', authType: 2 },
    { id: 17673, apiUrl: 'notify/sms/temp/create', methods: 'GET', authType: 2, type: 1, access: 1, uniqueAuth: grant },
  ]);
  await f.db.insert(table).values([
    { id: 5, type: 1, mark: 'same', name: '通知甲', isApp: 1, isWechat: 1, systemText: '仅详情可见' },
    { id: 2, type: 2, mark: 'same', name: '平台通知', isEntWechat: 1, isSms: 1, entWechatText: '平台文本' },
    { id: 1, type: 1, mark: 'same', name: '通知乙', isSystem: 1, isRoutine: 1 },
    { id: 3, type: 3, mark: 'hidden', name: '未知对象', systemText: 'HIDDEN' },
  ]);
  rows = await f.db.select().from(table).orderBy(table.id);
}, 30000);
afterEach(async () => {
  expect(await f.db.select().from(table).orderBy(table.id)).toEqual(rows);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function read(url: string, role: string | null = view) {
  const response = await f.request(url, role);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  const text = await response.text();
  expect(text).not.toMatch(/HIDDEN|未知对象|13900003456|192\.0\.2\.1|141414/);
  return JSON.parse(text);
}
it('keeps both member rows even with duplicate marks and projects flags without message bodies', async () => {
  const first = await read(index);
  expect(first).toMatchObject({ status: 200, data: { count: 2, list: [
    { id: 1, type: 1, is_system: 1, is_routine: 1 }, { id: 5, type: 1, is_app: 1, is_wechat: 1 },
  ] } });
  expect(JSON.stringify(first)).not.toMatch(/仅详情可见|平台通知|sms_id|system_text|variable/);
  expect((await read(index + '?type=1&page=2&limit=1', manage)).data).toEqual({ list: [first.data.list[1]], count: 2 });
  expect((await read(index + '?type=2')).data).toMatchObject({
    count: 1, list: [{ id: 2, type: 2, is_ent_wechat: 1, is_sms: 1 }],
  });
});
it('binds the numeric row to its catalog and never expands a duplicate mark', async () => {
  expect(await read(info + '?id=5&type=1')).toMatchObject({ status: 200, data: { id: 5, system_text: '仅详情可见' } });
  expect(await read(info + '?id=2')).toMatchObject({ status: 200, data: { id: 2, ent_wechat_text: '平台文本' } });
  for (const query of ['?id=5&type=2', '?id=3', '?id=99']) expect(await read(info + query))
    .toMatchObject({ status: 404, data: null });
});
it('enforces notification roles, no automatic API menu grants, HEAD and the separate write boundary', async () => {
  for (const route of [index, info + '?id=1']) {
    for (const role of [other, numeric]) expect(await read(route, role)).toMatchObject({ status: 400011, data: null });
    for (const role of [null, 'customer']) expect((await read(route, role)).status).not.toBe(200);
    const head = await f.request(route, manage, 'HEAD');
    expect(head.status).toBe(200); expect(await head.text()).toBe('');
    expect(head.headers.get('Cache-Control')).toContain('no-store');
  }
  for (const [path, method, msg] of [['save', 'POST', '请提交 UTF-8 JSON'], ['set_status/1/1/5', 'PUT', '站内信开关路径或参数无效']]) {
    const denied = await f.request(root + path, manage, method);
    expect(denied.headers.get('cache-control')).toContain('no-store');
    expect(await denied.json()).toMatchObject({ status: 400, msg, data: null });
  }
  expect(await (await f.request(root + 'unknown', manage, 'POST')).json()).toMatchObject({ status: 501, data: null });
});
it('rejects ambiguous selectors, malformed query bytes, out-of-range types and paging', async () => {
  for (const url of [index + '?type=0', index + '?type=03', index + '?type=3', index + '?page=102&limit=100',
    index + '?limit=101', index + '?type=1&%74ype=2', index + '?type=%ff', info, info + '?id=01',
    info + '?id=2147483648', info + '?mark=same', info + '?id=1&id=2', info + '?id=1&type='])
    expect(await read(url), url).toMatchObject({ status: 400, data: null });
});
it('does not turn failed reads into an empty catalog', async () => {
  await f.exec('ALTER TABLE system_notification RENAME TO unavailable_fixture');
  try {
    for (const url of [index, info + '?id=1']) {
      const response = await read(url);
      expect(response).toMatchObject({ status: 500, data: null });
      expect(JSON.stringify(response)).not.toMatch(/system_notification|unavailable_fixture/);
    }
  } finally { await f.exec('ALTER TABLE unavailable_fixture RENAME TO system_notification'); }
});

it('reads the archived desktop SMS application form without looking up a provider or a local template', async () => {
  const proof = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit/express-author-source-binding-20261026.json'), 'utf8')) as {
    PHP_sources: { file: string; raw_utf8: string; bytes: number; sha256: string }[];
  };
  function source(file: string, digest: string) {
    const matches = proof.PHP_sources.filter(row => row.file === file);
    expect(matches).toHaveLength(1);
    const [row] = matches;
    expect(row.sha256).toBe(digest);
    expect(Buffer.byteLength(row.raw_utf8)).toBe(row.bytes);
    expect(createHash('sha256').update(row.raw_utf8).digest('hex')).toBe(digest);
    return row.raw_utf8.split('\n').map(line => line.trim());
  }
  const client = source('view/admin/src/api/setting.js', 'e1f1fe9d8889821e5b9b3ae95dd843168d142620a3fd783868f980474cb011f3');
  expect(client.slice(250, 255)).toEqual(['export function smsRecordApi(params) {', 'return request({',
    'url: "notify/sms/record",', 'method: "get",', 'params,']);
  expect(client.slice(52, 56)).toEqual(['export function tempCreateApi() {', 'return request({',
    'url: "notify/sms/temp/create",', 'method: "get",']);
  const service = source('app/services/serve/ServeServices.php', 'e05ca254adfa2aef96ff6383240c40c36f20b82508f1726bf08acfe3543cc27e');
  expect(service[156]).toBe("return create_form('申请短信模板', $this->createSmsTemplateForm(), $this->url('/notify/sms/temp'), 'POST');");
  const hints = service.slice(143, 145).map(line => /placeholder\('([^']+)'\)/u.exec(line)?.[1]);
  expect(hints[0]).toBe('模板名称,如：订单支付成功');
  expect(hints[1]).toContain('{$pay_price}元，订单号{$order_id}');
  expect(service[144]).toContain("->type('textarea')");
  expect(service[144]).toContain('->rows(3)');
  expect(service[145]).toContain("radio('type', '模板类型', 1)");
  const options = [...service[145].matchAll(/'label' => '([^']+)', 'value' => (\d+)/gu)]
    .map(([, label, value]) => ({ label, value: Number(value) }));
  expect(options).toHaveLength(3);
  const response = await read(sms, permitted);
  expect(response.status).toBe(200);
  expect(response.data).toStrictEqual({ title: '申请短信模板', action: 'notify/sms/temp', method: 'POST', rules: [
    { type: 'input', field: 'title', title: '模板名称', value: '', props: { placeholder: hints[0] } },
    { type: 'input', field: 'content', title: '模板内容', value: '', props: { type: 'textarea', rows: 3, placeholder: hints[1] } },
    { type: 'radio', field: 'type', title: '模板类型', value: 1, options },
  ] });
  expect(await read(sms, manage + ',' + grant)).toEqual(response);
  const head = await f.request(sms, permitted, 'HEAD');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  expect(head.headers.get('cache-control')).toContain('no-store');
});

it('separates the SMS form grant from notification menus, accounts and submissions', async () => {
  for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'])
    expect(requiredAdminPermission(method, sms)).toBe(['GET', 'HEAD'].includes(method) ? grant : null);
  expect(requiredAdminPermission('POST', '/adminapi/notify/sms/temp')).toBe('sms_template_apply.manage');
  for (const role of [null, 'customer', store, division, grant, other, view, manage, manage + ',17673']) {
    const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' || role === store
      ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect(await read(sms, role), String(role)).toMatchObject({ status, data: null });
  }
  for (const suffix of ['?title=old', '?type=1', '?id=5', '?supplier_id=3', '?type=2&%74ype=1'])
    expect(await read(sms + suffix, permitted)).toMatchObject({ status: 400, data: null });
  for (const name of ['content-length', 'x-store-id', 'x-tenant-id', 'x-supplier-id', 'x-merchant-id', 'x-http-method-override']) {
    const response = await f.request(sms, permitted, 'GET', undefined, { [name]: '1' });
    expect(await response.json()).toMatchObject({ status: 400, data: null });
  }
  await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8104));
  try {
    expect(await read(sms, permitted)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
  } finally {
    await f.db.update(systemRole).set({ rules: permitted }).where(eq(systemRole.id, 8104));
  }
});

it('reads the archived SMS result codes without exposing recipients, credentials or message contents', async () => {
  const proof = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit/bargain-records-source-binding-20261027.json'), 'utf8')) as {
    PHP_sources: { file: string; raw_utf8: string }[];
  };
  const sql = proof.PHP_sources.find(row => row.file === 'public/install/crmeb.sql')!.raw_utf8;
  expect(createHash('sha256').update(sql).digest('hex')).toBe('0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a');
  const schema = sql.split('\n').slice(1909, 1921);
  expect(schema[0]).toContain('eb_sms_record');
  expect(schema[8]).toContain('100=成功,130=失败,131=空号,132=停机,133=关机,134=无状态');
  const snapshot = () => f.db.select().from(smsRecord).orderBy(smsRecord.id);
  const before = await snapshot();
  const page = await read(records, auditor);
  expect(page.status).toBe(200);
  const list = [
    { id: 7, add_time: 1700000003, resultcode: 100, result: '成功' },
    { id: 6, add_time: 1700000002, resultcode: 134, result: '无状态' },
    { id: 5, add_time: 1700000002, resultcode: 133, result: '关机' },
    { id: 4, add_time: 1700000001, resultcode: 132, result: '停机' },
    { id: 3, add_time: 1700000001, resultcode: 131, result: '空号' },
    { id: 2, add_time: 1700000000, resultcode: 130, result: '失败' },
    { id: 1, add_time: 1700000000, resultcode: 100, result: '成功' },
    { id: 8, add_time: null, resultcode: null, result: '未知' },
  ];
  expect(page.data).toStrictEqual({ list, page: 1, limit: 20, count: 8 });
  expect((await read(records + '?page=2&limit=2', auditor)).data).toStrictEqual({ list: list.slice(2, 4), page: 2, limit: 2, count: 8 });
  expect((await read(records + '?from=1700000001&to=1700000003', auditor)).data.list).toEqual(list.slice(1, 5));
  expect((await read(records + '?resultcode=100&limit=1&page=2', manage + ',' + audit)).data)
    .toStrictEqual({ list: [list[6]], count: 2, page: 2, limit: 1 });
  expect((await read(records + '?resultcode=100&from=1700000001&to=1700000003', auditor)).data)
    .toStrictEqual({ list: [], count: 0, page: 1, limit: 20 });
  expect(await snapshot()).toEqual(before);
});

it('separates SMS audit from notification and template rights, and checks current platform scope', async () => {
  for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'])
    expect(requiredAdminPermission(method, records)).toBe(['GET', 'HEAD'].includes(method) ? audit : null);
  for (const role of [null, 'customer', branch, shop, audit, manage + ',17674', view, manage, permitted]) {
    const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' || role === shop
      ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect(await read(records, role), String(role)).toMatchObject({ status, data: null });
  }
  const head = await f.request(records, auditor, 'HEAD');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  expect((await f.request('/api/admin/notify/sms/record', auditor)).status).toBe(404);
  await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8110));
  try {
    expect(await read(records, auditor)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
  } finally {
    await f.db.update(systemRole).set({ rules: auditor }).where(eq(systemRole.id, 8110));
  }
});
it('rejects ambiguous filters and tenant overrides, and fails closed when the audit table is unavailable', async () => {
  for (const params of ['phone=123', 'uid=5', 'store_id=1', 'resultcode=999', 'resultcode=0100', 'resultcode=',
    'from=1&to=1', 'from=-1', 'to=2147483649', 'limit=101', 'limit=0', 'page=502', 'page=1&%70age=2'])
    expect(await read(records + '?' + params, auditor), params).toMatchObject({ status: 400, data: null });
  for (const key of ['x-tenant-id', 'x-supplier-id', 'x-store-id', 'x-http-method-override', 'content-length'])
    expect(await (await f.request(records, auditor, 'GET', undefined, { [key]: '2' })).json()).toMatchObject({ status: 400, data: null });
  await f.exec('ALTER TABLE sms_record RENAME TO unavailable_sms_fixture');
  try {
    const result = await read(records, auditor);
    expect(result).toMatchObject({ status: 500, data: null });
    expect(JSON.stringify(result)).not.toMatch(/sms_record|unavailable_sms_fixture/);
  } finally { await f.exec('ALTER TABLE unavailable_sms_fixture RENAME TO sms_record'); }
});
