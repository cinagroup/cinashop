import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { notificationTemplate as template, orderNotificationDelivery, storeOrderOutbox,
  systemLog, systemMenus, systemNotification, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { configuredTemplate } from '@/services/order/OrderNotificationOutboxService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const manage = 'notification.manage', routine = 'routine_template.view', wechat = 'wechat_template.view';
const mini = { path: '/adminapi/app/routine', type: 0 as 0 | 1, name: 'routine', grant: routine, id: 101, role: manage + ',' + routine };
const official = { path: '/adminapi/app/wechat/template', type: 1 as 0 | 1, name: 'wechat', grant: wechat, id: 102, role: manage + ',' + wechat };
const channels = [mini, official];
type Channel = typeof mini;
const menus = channels.flatMap(({ path, grant }, i) => [
  { apiUrl: path, methods: 'POST' }, { apiUrl: path + '/set_status/<id>/<status>', methods: 'PUT' },
].map((row, j) => ({ ...row, id: 1900041140 + i * 2 + j, uniqueAuth: grant, type: 1, access: 1, authType: 2 })));
const numeric = menus.map(item => item.id).join(',');
const adjacent = 'wechat_routine.manage,wechat_content.manage,wechat_base.manage,config.manage,notification.view';
const key = crypto.randomUUID();
const fields = { title: '本地模板', mark: 'local_message', tempid: 'PRIVATE-provider' };
const imported = { content: 'PRIVATE-body', example: 'PRIVATE-example', kid: 'PRIVATE-keywords',
  notificationId: 'PRIVATE-association', title: '原始标题', tempid: 'PRIVATE-original', status: 0, addTime: 12345 };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = () => f.db.select().from(template).orderBy(template.id);
const audit = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const untouched = async () => ({
  events: await f.db.select().from(systemNotification), outbox: await f.db.select().from(storeOrderOutbox),
  deliveries: await f.db.select().from(orderNotificationDelivery), roles: await f.db.select().from(systemRole).orderBy(systemRole.id),
});
let initial: Awaited<ReturnType<typeof untouched>>;
let expected: Awaited<ReturnType<typeof snapshot>>;
let actions: { adminId: number; method: string; type: string; path: string; action: string }[];

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network request'));
  f = await adminLegacyHttp([template, systemLog, systemNotification, storeOrderOutbox, orderNotificationDelivery],
    [mini.role, official.role, manage, routine, wechat, adjacent, manage + ',' + numeric, numeric, routine + ',' + numeric, wechat + ',' + numeric], key);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values(menus);
  await f.db.insert(systemNotification).values({ mark: 'order_user_groups_success', isRoutine: 1, isWechat: 1 });
  await f.db.insert(storeOrderOutbox).values({ id: 91, eventKey: 'synthetic-event', eventType: 'order.paid',
    aggregateId: 7, payload: { orderId: 7, orderNo: 'synthetic-order' } });
  await f.db.insert(orderNotificationDelivery).values({ outboxId: 91, eventKey: 'synthetic-event', orderId: 7,
    userId: 12, noticeMark: 'order_user_groups_success', channel: 'wechat_routine', templateCode: 'PRIVATE-pinned',
    target: 'PRIVATE-target', payload: { kind: 'wechat_routine', data: {}, url: '' } });
  initial = await untouched();
}, 30000);
beforeEach(async () => {
  session.mockClear();
  f.session.close.mockClear();
  actions = [];
  await f.exec('TRUNCATE notification_template, system_log RESTART IDENTITY');
  // Imported routine rows can still have the default textual type "wechat".
  await f.db.insert(template).values([
    { ...imported, id: 101, legacyType: 0, mark: '3098' },
    { ...imported, id: 102, legacyType: 1, mark: '42984' },
    { ...imported, id: 103, legacyType: 0, mark: '1470' },
    { ...imported, id: 104, legacyType: 1, mark: '51729' },
    { ...imported, id: 105, legacyType: 0, mark: '1451', tempid: '  ' },
    { ...imported, id: 106, legacyType: 1, mark: '48058', tempid: '' },
    { ...imported, id: 107, legacyType: -1, mark: 'unchannelled' },
    { ...imported, id: 108, legacyType: 2, mark: 'invalid_channel' },
    { ...imported, id: 109, legacyType: 1, mark: '42984' },
  ]);
  expected = await snapshot();
});
afterEach(async () => {
  expect(await snapshot()).toEqual(expected);
  const logs = await audit();
  expect(logs.map(({ adminId, method, type, path, action }) => ({ adminId, method, type, path, action }))).toEqual(actions);
  expect(JSON.stringify(logs)).not.toMatch(/PRIVATE-|原始标题|本地模板/);
  expect(await untouched()).toEqual(initial);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function write(channel: Channel, suffix: string, body?: string, role: string | null = channel.role,
  headers?: Record<string, string>) {
  const method = suffix.startsWith('/set_status/') ? 'PUT' : 'POST';
  const response = await f.request(channel.path + suffix, role, method, body, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; data: { id: number; type: number; status: number } | null }>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE-|"tempid"|"kid"|"example"|"content"|notification_id|notification_template|INSERT |UPDATE |SELECT /);
  if (result.status !== 200 || method === 'PUT') expect(result.data).toBeNull();
  return result;
}
const post = (channel: Channel, value: object) => write(channel, '', JSON.stringify(value));
const toggle = (channel: Channel, id: number, status = 1, body?: string) => write(channel, '/set_status/' + id + '/' + status, body);
function log(channel: Channel, method: string, id: number, status: number) {
  actions.push({ method, adminId: 8100 + channel.type, type: 'template_write',
    path: channel.path + (method === 'PUT' ? '/set_status/:id/:status' : ''),
    action: JSON.stringify({ id, type: channel.type, status }) });
}
async function create(channel: Channel, value: object, mark: string, status = 0) {
  const result = await post(channel, value);
  expect(result.status).toBe(200);
  expect(result.data).toEqual({ id: expect.any(Number), type: channel.type, status });
  const id = result.data!.id;
  expect(id).toBeGreaterThan(0);
  expect(expected.some(row => row.id === id)).toBe(false);
  const [added] = await f.db.select().from(template).where(eq(template.id, id));
  expect(added).toMatchObject({ id, title: fields.title, mark, status, type: channel.name, legacyType: channel.type,
    tempid: fields.tempid, notificationId: '0', kid: '' });
  expect(added.addTime).toBeGreaterThan(0);
  expected.push(added);
  expected.sort((a, b) => a.id - b.id);
  log(channel, 'POST', id, status);
  return added;
}
async function change(channel: Channel, id: number, status: number, body?: string) {
  const row = expected.find(item => item.id === id)!;
  expect(row.status).not.toBe(status);
  expect((await toggle(channel, id, status, body)).status).toBe(200);
  row.status = status;
  log(channel, 'PUT', id, status);
}

it('requires both live grants for each resource without granting either channel from copied menus', async () => {
  const tenant = await createToken(8100, 'supplier', 'synthetic', key);
  for (const channel of channels) {
    const other = channel === mini ? official : mini;
    for (const suffix of ['/set_status/1/0', '/set_status/:id/:status', '/set_status/2147483647/1']) {
      expect(requiredAdminPermission('PUT', channel.path + suffix)).toBe(manage);
      for (const verb of ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE']) expect(requiredAdminPermission(verb, channel.path + suffix)).toBeNull();
    }
    for (const suffix of ['', '/set_status/' + channel.id + '/1']) {
      const body = suffix ? undefined : JSON.stringify(fields);
      expect(requiredAdminPermission(suffix ? 'PUT' : 'POST', channel.path + suffix)).toBe(manage);
      for (const role of [null, 'customer', manage, routine, wechat, other.role, adjacent, numeric, manage + ',' + numeric, channel.grant + ',' + numeric]) {
        expect((await write(channel, suffix, body, role)).status, channel.path + suffix + ' ' + role)
          .toBe(role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
      }
      expect((await write(channel, suffix, body, null, { authorization: 'Bearer ' + tenant.token })).status)
        .toBe(ApiErrorCode.ERR_BANNED);
      expect((await f.request(channel.path.replace('/adminapi/', '/api/admin/') + suffix,
        channel.role, suffix ? 'PUT' : 'POST', body)).status).toBe(404);
    }
  }
});

it('accepts the actual create-form fields, keeps disabled defaults, and reads back only matching channel metadata', async () => {
  for (const channel of channels) {
    const form = await f.request(channel.path + '/create', channel.role);
    const { data } = await form.json<{ data: { rules: { field: string; value: string | number }[] } }>();
    const values = Object.fromEntries(data.rules.map(rule => [rule.field, rule.value]));
    expect(values).toMatchObject({ type: channel.name, status: 0 });
    const content = 'PRIVATE-body', example = 'PRIVATE-example';
    const row = await create(channel, { ...values, ...fields, content, example }, fields.mark);
    expect(row).toMatchObject({ content, example });
    const detail = await f.request(channel.path + '/' + row.id, channel.grant);
    expect(await detail.json()).toMatchObject({ status: 200, data: { id: row.id, type: channel.type, status: 0,
      name: fields.title, tempkey: fields.mark, tempid_configured: true } });
    const other = channel === mini ? official : mini;
    expect(await (await f.request(other.path + '/' + row.id, other.grant)).json()).toMatchObject({ status: 404, data: null });
    const legacy = await create(channel, { name: fields.title, tempkey: 'old_template', tempid: fields.tempid }, 'old_template');
    expect(legacy).toMatchObject({ content: '', example: '', status: 0 });
  }
});

it('rejects alternate identities, duplicate JSON, cross-channel declarations, ambiguous aliases and invalid fields', async () => {
  for (const channel of channels) {
    const other = channel === mini ? official : mini;
    for (const patch of [{ id: 0 }, { id: channel.id }, { id: null }, { type: other.name }, { type: channel.type },
      { legacyType: channel.type }, { legacy_type: channel.type }, { name: fields.title }, { tempkey: fields.mark },
      { add_time: 1 }, { kid: 'PRIVATE-keywords' }, { notification_id: '1' }, { title: '  ' }, { mark: 'not valid' },
      { tempid: '\t ' }, { status: 2 }, { title: 'a'.repeat(129) }, { mark: 'a'.repeat(129) }, { tempid: 'x'.repeat(101) },
      { example: 'a'.repeat(301) }, { content: 'a'.repeat(4001) }, { mark: '1470' }, { mark: '51729' },
      { mark: 'order_fictitious_success' }, { mark: '3098' }, { content: 'x\u0000' }]) {
      expect((await post(channel, { ...fields, ...patch })).status, Object.keys(patch)[0]).toBe(400);
    }
    for (const body of [undefined, '', '{}', '[]', 'null', '{"title":"a","tit\\u006ce":"b","mark":"local","tempid":"id"}']) {
      expect((await write(channel, '', body)).status).toBe(400);
    }
    for (const headers of [{ 'content-type': 'text/plain' }, { 'content-encoding': 'gzip' }] as Record<string, string>[]) {
      expect((await write(channel, '', JSON.stringify(fields), channel.role, headers)).status).toBe(400);
    }
    expect((await write(channel, '', ' '.repeat(96 * 1024) + JSON.stringify(fields))).status).toBe(400);
    expect((await toggle(channel, channel.id, 1, ' '.repeat(1024) + '{}')).status).toBe(400);
    expect((await write(channel, '/set_status/' + channel.id + '/1', undefined, channel.role, { 'content-length': '1' })).status).toBe(400);
    expect((await write(channel, '?status=1', JSON.stringify(fields))).status).toBe(400);
    for (const suffix of ['/0/1', '/01/1', '/2147483648/1', '/%31/1', '/101/2', '/101/01', '/101/%31', '/101/0?type=0'])
      expect((await write(channel, '/set_status' + suffix)).status, suffix).toBe(400);
    for (const body of ['null', '[]', '{"status":1}', '{"tempid":"PRIVATE-change"}', '{"id":101}'])
      expect((await toggle(channel, channel.id, 1, body)).status).toBe(400);
    for (const id of [other.id, 107, 108, 999]) expect((await toggle(channel, id)).status).toBe(404);
  }
  expect((await post(official, { name: fields.title, tempkey: '3098', tempid: fields.tempid })).status).toBe(400);
});

it('only sets status on the exact legacy channel, never reauthors imported columns or audits duplicate requests', async () => {
  await f.exec("CREATE FUNCTION reject_template_edits() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'unexpected template edit'; END$$;" +
    'CREATE TRIGGER protect_import BEFORE UPDATE OF title, content, type, mark, add_time, notification_id, legacy_type, kid, example, tempid ' +
    'ON notification_template FOR EACH ROW EXECUTE FUNCTION reject_template_edits()');
  try {
    for (const channel of channels) {
      const mark = channel === mini ? '3098' : '42984';
      expect(await configuredTemplate(f.db, mark, channel.type)).toBe('');
      await change(channel, channel.id, 1);
      expect(await configuredTemplate(f.db, mark, channel.type)).toBe(imported.tempid);
      expect((await toggle(channel, channel.id, 1, '{}')).status).toBe(200);
      expect(await snapshot()).toEqual(expected);
      await change(channel, channel.id, 0, '{}');
      expect((await toggle(channel, channel.id, 0)).status).toBe(200);
      expect(await configuredTemplate(f.db, mark, channel.type)).toBe('');
    }
  } finally {
    await f.exec('DROP TRIGGER protect_import ON notification_template; DROP FUNCTION reject_template_edits()');
  }
});

it('keeps semantic and old group-success keys on a single numeric source, with no enabled duplicate or empty provider ID', async () => {
  const semantic = { ...fields, mark: 'order_user_groups_success', status: 1 };
  const legacy = { name: fields.title, tempkey: '3098', tempid: fields.tempid };
  const saved = await create(mini, semantic, '3098', 1);
  expect(await configuredTemplate(f.db, '3098', 0)).toBe(fields.tempid);
  expect((await toggle(mini, mini.id)).status).toBe(409);
  expect((await post(mini, { ...legacy, status: 1 })).status).toBe(409);
  const disabled = await create(mini, legacy, '3098');
  expect(saved.id).toBe(1);
  await change(mini, saved.id, 0);
  await change(mini, disabled.id, 1);
  expect((await post(mini, semantic)).status).toBe(409);
  expect((await post(official, semantic)).status).toBe(400);
  expect((await toggle(mini, 105)).status).toBe(409);
  expect((await toggle(official, 106)).status).toBe(409);
  await change(official, official.id, 1);
  expect((await toggle(official, 109)).status).toBe(409);
});

it('guards the withdrawal aliases in both writers while keeping distinct semantic mini events and channels independent', async () => {
  for (const channel of channels) {
    const id = channel === mini ? 103 : 104;
    const marks = channel === mini ? ['user_extract', 'user_balance_change'] : ['user_extract'];
    await change(channel, id, 1);
    for (const mark of marks) {
      const input = { ...fields, mark, status: 1 };
      expect((await post(channel, input)).status).toBe(409);
      const editor = await f.request('/adminapi/notification/save', manage, 'POST', JSON.stringify({ ...input, type: channel.name }));
      expect(await editor.json()).toMatchObject({ status: 400, data: null });
    }
    await change(channel, id, 0);
    for (const mark of marks) await create(channel, { ...fields, mark, status: 1 }, mark, 1);
    expect((await toggle(channel, id)).status).toBe(409);
  }
});

it('rechecks both grants in the transaction after middleware admission, including a status replay', async () => {
  for (const channel of channels) {
    const db = f.session.container.db, run = db.transaction.bind(db);
    for (const rules of [manage, channel.grant]) {
      for (const action of [() => post(channel, fields), () => toggle(channel, channel.id), () => toggle(channel, channel.id, 0)]) {
        const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
          await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100 + channel.type));
          return run(callback);
        });
        try {
          expect((await action()).status).toBe(ApiErrorCode.ERR_AUTH);
          expect(gate).toHaveBeenCalledOnce();
        } finally {
          gate.mockRestore();
          await f.db.update(systemRole).set({ rules: channel.role }).where(eq(systemRole.id, 8100 + channel.type));
        }
      }
    }
  }
});

it('rolls back both changes on missing audit or authority revoked during the audit', async () => {
  const probes: [string, number][] = [
    ['RETURN NULL;', 500],
    ["UPDATE system_role SET rules='notification.manage' WHERE id=NEW.admin_id; RETURN NEW;", ApiErrorCode.ERR_AUTH],
    ["UPDATE system_role SET rules='routine_template.view,wechat_template.view' WHERE id=NEW.admin_id; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ];
  for (const [statement, status] of probes) {
    await f.exec('CREATE FUNCTION audit_interference() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + statement +
      ' END$$; CREATE TRIGGER fail_audit BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION audit_interference()');
    try {
      for (const channel of channels) {
        expect((await post(channel, fields)).status).toBe(status);
        expect((await toggle(channel, channel.id)).status).toBe(status);
        expect(await snapshot()).toEqual(expected);
        expect(await audit()).toEqual([]);
      }
    } finally { await f.exec('DROP TRIGGER fail_audit ON system_log; DROP FUNCTION audit_interference()'); }
  }
});

it('verifies persisted templates and audits after deferred triggers, including enabled source conflicts', async () => {
  const probes: [string, number][] = [
    ["UPDATE system_log SET action='PRIVATE-tampered' WHERE id=NEW.id;", 500],
    ["UPDATE notification_template SET tempid='PRIVATE-tampered' WHERE id=(NEW.action::jsonb->>'id')::int;", 500],
    ["INSERT INTO notification_template (mark,legacy_type,status,tempid) SELECT mark,legacy_type,1,'PRIVATE-other' " +
      "FROM notification_template WHERE id=(NEW.action::jsonb->>'id')::int;", 409],
  ];
  for (const [statement, code] of probes) {
    await f.exec('CREATE FUNCTION late_change() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + statement +
      ' RETURN NEW; END$$; CREATE CONSTRAINT TRIGGER tamper AFTER INSERT ON system_log DEFERRABLE INITIALLY DEFERRED ' +
      'FOR EACH ROW EXECUTE FUNCTION late_change()');
    try {
      for (const channel of channels) {
        expect((await post(channel, { ...fields, status: 1 })).status).toBe(code);
        expect((await toggle(channel, channel.id)).status).toBe(code);
        expect(await snapshot()).toEqual(expected);
        expect(await audit()).toEqual([]);
      }
    } finally { await f.exec('DROP TRIGGER tamper ON system_log; DROP FUNCTION late_change()'); }
  }
});
