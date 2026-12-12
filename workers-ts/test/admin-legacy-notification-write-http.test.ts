import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { withTx } from '@/lib/di';
import { notificationTemplate, orderNotificationDelivery, storeOrder, storeOrderCartInfo, storeOrderOutbox,
  systemAdmin, systemConfig, systemLog, systemMenus, systemMessage, systemNotification as catalog,
  systemRole, user, wechatUser } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ORDER_DELIVERY_NOTICE_EVENT, processOrderNotificationOutboxEvent } from '@/services/order/OrderNotificationOutboxService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const key = crypto.randomUUID();
const root = '/adminapi/setting/notification/', save = root + 'save', status = root + 'set_status/';
const enable = status + 'is_system/1/21', disable = status + 'is_system/0/21';
const manage = 'notification.manage', read = 'notification.view', second = manage + ',config.view';
const roles = [manage, second, read, '8701,8702', 'wechat_content.manage,config.manage,order.manage,routine_template.view',
  manage + ',user.view', manage + ',order.view'];
const member = {
  id: 21, type: 1, mark: 'order_postage_success', name: '快递发货', title: '发货提醒',
  systemTitle: '包裹已寄出', systemText: '请查收订单 {order_id}', isSystem: 0,
  isWechat: 1, isRoutine: 1, isApp: 1, isSms: 1, isEntWechat: 1, appId: 99,
  wechatId: 'PRIVATE-wechat', routineId: 'PRIVATE-routine', smsId: 'PRIVATE-sms', smsText: 'PRIVATE-sms-body',
  entWechatText: 'PRIVATE-enterprise', url: 'PRIVATE-link', variable: 'PRIVATE-variable', addTime: 90,
};
const body = { id: 21, mark: member.mark, type: 1, is_system: 1, system_title: '新的标题', system_text: '订单 {order_id} 已发货' };
const rows = () => f.db.select().from(catalog).orderBy(catalog.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const untouched = () => Promise.all([orderNotificationDelivery, notificationTemplate, storeOrderOutbox, systemConfig, user, wechatUser,
  systemRole, storeOrder, storeOrderCartInfo].map(table => f.db.select().from(table)));
let f: Awaited<ReturnType<typeof adminLegacyHttp>>, initial: Awaited<ReturnType<typeof untouched>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external notifications'));
  f = await adminLegacyHttp([catalog, systemLog, systemMessage, notificationTemplate, orderNotificationDelivery,
    storeOrderOutbox, systemConfig, user, wechatUser, storeOrder, storeOrderCartInfo], roles, key);
  session.mockReturnValue(f.session);
  await f.exec('CREATE UNIQUE INDEX smsg_event_key_uq ON system_message(event_key)');
  await f.db.insert(systemMenus).values([
    { id: 8701, authType: 2, apiUrl: save, methods: 'POST' },
    { id: 8702, authType: 2, apiUrl: enable, methods: 'PUT' },
    { id: 8703, authType: 2, apiUrl: save, methods: 'POST', uniqueAuth: manage },
    { id: 8704, authType: 2, apiUrl: enable, methods: 'PUT', uniqueAuth: manage },
  ]);
  await f.db.update(systemAdmin).set({ relationId: 11 }).where(eq(systemAdmin.id, 8105));
  await f.db.update(systemAdmin).set({ divisionId: 12 }).where(eq(systemAdmin.id, 8106));
  await f.db.insert(notificationTemplate).values({ mark: member.mark, tempid: 'PRIVATE-provider' });
  await f.db.insert(storeOrder).values({ id: 42, uid: 32, orderId: 'ORDER42', paid: 1, status: 1 });
  await f.db.insert(user).values({ uid: 32, nickname: 'PRIVATE-NAME', phone: '13800111111' });
  initial = await untouched();
}, 30000);

beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.exec('TRUNCATE system_notification, system_log, system_message');
  await f.db.insert(catalog).values([
    member,
    { id: 22, mark: 'order_fictitious_success' }, { id: 23, mark: 'order_refund', type: 2 },
    { id: 24, mark: 'not_a_known_event' }, { id: 25, mark: 'kefu_send_extract_application' },
    { id: 26, mark: 'order_user_groups_success', isSystem: 3 },
    { id: 27, mark: 'user_extract', isSystem: 1, systemText: '<unsafe>', systemTitle: '原消息' },
    { id: 28, mark: 'user_balance_change' }, { id: 29, mark: 'send_order_refund_no_status' }, { id: 30, mark: 'order_deliver_success' },
  ]);
});
afterEach(async () => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
  expect(await untouched()).toEqual(initial);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function detail(id = 21, role = manage) {
  const response = await f.request(root + 'info?id=' + id, role);
  const envelope = await response.json<{ status: number; data: Record<string, unknown> }>();
  expect(envelope.status).toBe(200);
  expect(envelope.data).not.toHaveProperty('stamp');
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const tag = response.headers.get('etag');
  expect(tag).toMatch(/^"[a-f0-9]{64}"$/u);
  return { tag: tag!, data: envelope.data };
}

async function send(path: string, tag: string | null, input?: unknown, role: string | null = manage, extra: Record<string, string> = {}) {
  const value = typeof input === 'string' ? input : JSON.stringify(input);
  const response = await f.request(path, role, path.startsWith(status) ? 'PUT' : 'POST', value,
    { ...(tag ? { 'If-Match': tag } : {}), ...extra });
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; data: unknown }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|system_notification|新的标题|订单 \{order_id\}|[a-f0-9]{64}/u);
  return { ...result, tag: response.headers.get('etag'), http: response.status };
}

it('keeps writes on the platform notification grant, including directory reads and numeric-menu isolation', async () => {
  const before = await rows(), { tag } = await detail();
  expect(requiredAdminPermission('POST', save)).toBe(manage);
  for (const path of [enable, status + ':type/:status/:id']) expect(requiredAdminPermission('PUT', path)).toBe(manage);
  expect(requiredAdminPermission('GET', root + 'info')).toBe(read);
  const grants = new AdminPermissionService(f.session.container);
  const implicit = await grants.resolveRulePermissionKeys(roles[3]);
  expect(implicit).not.toContain(manage);
  expect(implicit).not.toContain(read);
  // An existing explicit named grant is independent of the URL, and still implies read.
  for (const menu of ['8703', '8704']) {
    const explicit = await grants.resolveRulePermissionKeys(menu);
    expect(explicit).toContain(manage); expect(explicit).toContain(read);
  }
  for (const role of [null, 'customer', ...roles.slice(2)]) {
    const code = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' || role === roles[5] ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    for (const path of [save, enable]) expect((await send(path, tag, path === save ? body : {}, role)).status, String(role)).toBe(code);
  }
  const supplier = await createToken(8100, 'supplier', 'synthetic', key);
  expect((await send(save, tag, body, null, { Authorization: 'Bearer ' + supplier.token })).status).toBe(ApiErrorCode.ERR_BANNED);
  expect((await f.request('/api/admin/setting/notification/save', manage, 'POST', '{}')).status).toBe(404);
  for (const path of [save, enable]) expect(await (await f.request(path, manage)).json()).toMatchObject({ status: 501, data: null });
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});

it('edits only the three in-app columns and makes unchanged submissions no-ops with metadata-only audit', async () => {
  const original = await rows(), old = await detail();
  const result = await send(save, old.tag, body);
  expect(result).toMatchObject({ http: 200, status: 200, data: { id: 21, type: 1, mark: member.mark, is_system: 1 } });
  const fresh = await detail();
  expect(fresh.tag).not.toBe(old.tag);
  expect(fresh.tag).toBe(result.tag);
  expect(fresh.data).toEqual({ ...old.data, ...body });
  expect(await rows()).toEqual([{ ...original[0], isSystem: 1, systemTitle: body.system_title, systemText: body.system_text }, ...original.slice(1)]);
  expect(await send(save, fresh.tag, body)).toMatchObject({ status: 200, tag: fresh.tag });
  expect(await send(enable, fresh.tag, {})).toMatchObject({ status: 200, tag: fresh.tag });
  const off = await send(disable, fresh.tag);
  expect(off).toMatchObject({ status: 200, data: { is_system: 0 } });
  expect((await detail()).data).toEqual({ ...fresh.data, is_system: 0 });
  expect((await send(disable, off.tag)).tag).toBe(off.tag);
  expect(await logs()).toMatchObject([
    { method: 'POST', path: save, type: 'notification_system', adminId: 8100 },
    { method: 'PUT', path: disable, type: 'notification_system', adminId: 8100 },
  ]);
  expect(JSON.stringify(await logs())).not.toMatch(/PRIVATE|新的标题|订单 \{order_id\}|[a-f0-9]{64}/u);
});

it('feeds the real historical consumer, preserves an existing inbox row and does not enqueue provider delivery', async () => {
  const mark = 'order_fictitious_success', target = { ...body, id: 22, mark, is_system: 0, system_title: '订单 {order_id}', system_text: '虚拟商品已交付' };
  const event = { id: 1, aggregateId: 42, eventKey: ORDER_DELIVERY_NOTICE_EVENT + ':42', eventType: ORDER_DELIVERY_NOTICE_EVENT,
    payload: { orderId: 42, orderNo: 'ORDER42', userId: 32, deliveryType: 'fictitious' as const, deliveryName: '', deliveryId: '', userAddress: '' } };
  const consume = () => withTx(f.session.container, tx => processOrderNotificationOutboxEvent(tx, event, 100));
  const saved = await send(save, (await detail(22)).tag, target);
  expect(saved.status).toBe(200);
  expect(await consume()).toBe('disabled');
  const enabled = await send(status + 'is_system/1/22', saved.tag);
  expect(enabled.status).toBe(200);
  expect(await f.db.select().from(systemMessage)).toEqual([]);
  expect(await consume()).toBe('created');
  const messages = await f.db.select().from(systemMessage);
  expect(messages).toMatchObject([{ title: '订单 ORDER42', content: target.system_text, userId: 32, mark, type: 1 }]);
  expect((await send(status + 'is_system/0/22', enabled.tag)).status).toBe(200);
  expect(await consume()).toBe('disabled');
  expect(await f.db.select().from(systemMessage)).toEqual(messages);
});

it('requires the same operator, row and strong revision after a same-value or unrelated channel change', async () => {
  const { tag } = await detail(), before = await rows();
  for (const match of [null, '*', 'W/' + tag, tag + ', ' + tag]) {
    expect((await send(save, match, body)).status).toBe(match ? 400 : 412);
  }
  for (const [match, role] of [[tag, second], [(await detail(22)).tag, manage], [(await detail(21, read)).tag, manage]]) {
    expect(await send(enable, match, {}, role)).toMatchObject({ http: 412, status: 412 });
  }
  await f.db.update(catalog).set({ isSystem: 0 }).where(eq(catalog.id, 21));
  expect((await send(save, tag, body)).status).toBe(412);
  expect(await rows()).toEqual(before);
  const fresh = await detail();
  await f.db.update(catalog).set({ smsId: 'PRIVATE-edited' }).where(eq(catalog.id, 21));
  expect((await send(enable, fresh.tag)).status).toBe(412);
  expect(await logs()).toEqual([]);
});

it('rejects stale legacy submissions after an edit by the modern order notification handler', async () => {
  const old = await detail();
  const config = { isSystem: true, systemTitle: '订单 {order_id}', systemText: '现代编辑页保存' };
  const modern = await f.request('/adminapi/notification/order-config/' + member.mark, manage, 'PUT', JSON.stringify(config));
  expect(await modern.json()).toMatchObject({ status: 200, data: { ...config, isSystem: 1 } });
  const updated = await detail(), before = await rows();
  expect(updated.tag).not.toBe(old.tag);
  expect(updated.data).toMatchObject({ is_system: 1, system_title: config.systemTitle, system_text: config.systemText });
  expect((await send(disable, old.tag)).status).toBe(412);
  expect((await send(save, old.tag, body)).status).toBe(412);
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});

it('accepts only event-specific in-app placeholders for all eight member events', async () => {
  await f.db.update(catalog).set({ type: 1 }).where(eq(catalog.id, 23));
  await f.db.update(catalog).set({ isSystem: 0 }).where(eq(catalog.id, 26));
  for (const [id, mark, text] of [
    [21, member.mark, '{order_id}'],
    [22, 'order_fictitious_success', '{order_id}'],
    [23, 'order_refund', '{order_id} {pay_price} {refund_price}'],
    [26, 'order_user_groups_success', '{order_id} {count} {pink_time}'],
    [27, 'user_extract', '{date} {extract_number}'],
    [28, 'user_balance_change', '{extract_number} {date}'],
    [29, 'send_order_refund_no_status', '{order_id} {pay_price}'],
    [30, 'order_deliver_success', '{order_id}'],
  ] as const) {
    const edit = { ...body, id, mark, system_text: text, system_title: id === 21 ? 'a'.repeat(224) + '{order_id}' : body.system_title };
    const { tag } = await detail(id);
    expect((await send(save, tag, { ...edit, system_text: text + (text.includes('{order_id}') ? '{date}' : '{order_id}') })).status).toBe(400);
    expect((await send(save, tag, edit)).status).toBe(200);
    expect((await detail(id)).data).toMatchObject(edit);
  }
  expect(await logs()).toHaveLength(8);
});

it('rejects any cross-mark or cross-catalog selection, missing records and ambiguous sources including other catalog types', async () => {
  const { tag } = await detail();
  await f.db.insert(catalog).values({ id: 101, type: 2, mark: member.mark });
  const before = await rows();
  for (const id of [23, 24, 25, 99]) expect((await send(status + 'is_system/1/' + id, tag)).status).toBe(404);
  expect((await send(status + 'is_system/1/26', (await detail(26)).tag)).status).toBe(409);
  for (const path of [enable, save]) expect((await send(path, tag, path === save ? body : undefined)).status).toBe(409);
  expect((await send(save, tag, { ...body, mark: 'order_refund' })).status).toBe(412);
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});

it('admits only the literal system channel and canonical target with an empty toggle request', async () => {
  const { tag } = await detail(), before = await rows();
  for (const suffix of ['1/1/21', 'system/1/21', 'is_sms/1/21', 'is_routine/1/21', 'is_wechat/1/21', 'is_app/1/21',
    'is_ent_wechat/1/21', '%69s_system/1/21', 'is_system/2/21', 'is_system/1/021', 'is_system/1/2147483648', 'is_system/1/21?a=1'])
    expect((await send(status + suffix, tag)).status, suffix).toBe(400);
  for (const payload of [null, [], { id: 21 }, { is_system: 1 }, { is_sms: 1 }]) expect((await send(enable, tag, payload)).status).toBe(400);
  expect((await send(enable, tag, undefined, manage, { 'content-length': '1' })).status).toBe(400);
  expect((await send(save + '?id=21', tag, body)).status).toBe(400);
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});

it('rejects unsafe text, unsupported variables, title expansion overflow, weak flags and attempts to change other channels', async () => {
  const before = await rows(), { tag } = await detail();
  const edits = [{ id: '21' }, { type: 2 }, { mark: 'other' }, { is_system: true }, { is_system: 2 },
    { system_title: '' }, { system_text: '' }, { system_text: undefined }, { system_text: 'a'.repeat(513) },
    { system_title: 'a'.repeat(257) }, { system_title: 'a'.repeat(225) + '{order_id}' },
    ...['{phone}', '{user_address}', '{pay_price}', '{order_id', '<img>', 'https://example.invalid', 'token=value', 'a\u0000b', '\ud800'].map(system_text => ({ system_text })),
    ...['name', 'title', 'is_sms', 'is_routine', 'is_wechat', 'is_app', 'is_ent_wechat', 'sms_id', 'routine_id', 'url', 'variable', 'admin_id'].map(k => ({ [k]: 1 }))];
  for (const edit of edits) expect((await send(save, tag, { ...body, ...edit })).status).toBe(400);
  expect((await send(save, tag, '{"id":21,"id":22}')).status).toBe(400);
  expect((await send(save, tag, body, manage, { 'Content-Type': 'text/plain' })).status).toBe(400);
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});

it('validates enabled templates by event but permits switching off malformed historical text', async () => {
  const unsupported = await detail(27);
  const off = await send(status + 'is_system/0/27', unsupported.tag);
  expect(off.status).toBe(200);
  expect((await send(status + 'is_system/1/27', off.tag)).status).toBe(400);
  expect((await send(status + 'is_system/1/22', (await detail(22)).tag)).status).toBe(400);
  const corrected = { ...body, id: 27, mark: 'user_extract', system_text: '{date} 已提现 {extract_number}' };
  expect((await send(save, off.tag, corrected)).status).toBe(200);
  expect((await send(save, (await detail(29)).tag, { ...body, id: 29, mark: 'send_order_refund_no_status',
    system_text: '{order_id} 金额 {pay_price}' })).status).toBe(200);
});

it('rolls back text, flags and log together on a changed provider field, deferred audit error or revocation', async () => {
  const { tag } = await detail(), before = await rows();
  for (const [statement, code] of [
    ["UPDATE system_notification SET is_sms=0 WHERE id=21", 409],
    ["UPDATE system_log SET action='PRIVATE-unsafe' WHERE id=NEW.id", 409],
    ["UPDATE system_role SET rules='notification.view' WHERE id=8100", ApiErrorCode.ERR_AUTH],
  ] as const) {
    await f.exec('CREATE FUNCTION check_notification() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + statement +
      '; RETURN NEW; END $$; CREATE CONSTRAINT TRIGGER review_notification AFTER INSERT ON system_log DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_notification()');
    try { expect((await send(save, tag, body)).status).toBe(code); }
    finally { await f.exec('DROP TRIGGER review_notification ON system_log; DROP FUNCTION check_notification()'); }
    expect(await rows()).toEqual(before);
    expect(await logs()).toEqual([]);
  }
});
