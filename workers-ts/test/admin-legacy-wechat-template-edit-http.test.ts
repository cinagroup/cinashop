import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { notificationTemplate as template, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const manage = 'notification.manage';
const mini = { path: '/adminapi/app/routine', type: 0, id: 211, mark: '1470', view: 'routine_template.view' };
const official = { path: '/adminapi/app/wechat/template', type: 1, id: 212, mark: '51729', view: 'wechat_template.view' };
const channels = [mini, official];
type Channel = typeof mini;
const role = (channel: Channel) => manage + ',' + channel.view;
const menus = channels.flatMap(({ path, view }, i) => [
  { apiUrl: path + '/<id>/edit', methods: 'GET' }, { apiUrl: path + '/<id>', methods: 'PUT' },
].map((route, j) => ({ ...route, id: 1900041170 + i * 2 + j, uniqueAuth: view, access: 1, type: 1, authType: 2 })));
const numeric = menus.map(item => item.id).join(',');
const adjacent = 'notification.view,wechat_content.manage,wechat_routine.manage,config.manage';
const imported = {
  title: '旧模板标题', tempid: 'PRIVATE-provider', content: ' PRIVATE-mapping\n ', example: ' PRIVATE-sample ',
  kid: 'PRIVATE-keywords', notificationId: 'PRIVATE-association', addTime: 12345, status: 0,
};
const fields = ['version', 'title', 'mark', 'tempid', 'content', 'example', 'clear_content', 'clear_example', 'status'];
type Form = { title: string; action: string; method: 'PUT'; rules: { type: string; field: string; value: string | number }[] };
type Entry = { action: string; method: 'PUT'; values: Record<string, string | number> };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const rows = () => f.db.select().from(template).orderBy(template.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
let expected: Awaited<ReturnType<typeof rows>>;
let actions: { adminId: number; type: string; action: string; method: string; path: string }[];

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network request'));
  f = await adminLegacyHttp([template, systemLog], [
    ...channels.map(role), manage, adjacent, numeric, manage + ',' + numeric,
    ...channels.flatMap(({ view }) => [view, view + ',' + numeric]),
  ]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values(menus);
}, 30000);
beforeEach(async () => {
  session.mockClear();
  f.session.close.mockClear();
  actions = [];
  await f.exec('TRUNCATE notification_template, system_log RESTART IDENTITY');
  await f.db.insert(template).values([
    // Imported routine rows can retain the textual type's default "wechat".
    ...channels.map(({ id, mark, type }) => ({ ...imported, id, mark, legacyType: type })),
    { ...imported, id: 213, mark: '3098', legacyType: 0, status: 1 },
    { ...imported, id: 214, mark: 'other_notice', legacyType: 1, status: 1 },
    { ...imported, id: 215, mark: 'unknown_channel', legacyType: -1 },
    { ...imported, id: 216, mark: 'unknown_channel', legacyType: 2 },
  ]);
  expected = await rows();
});
afterEach(async () => {
  expect(await rows()).toEqual(expected);
  const records = await logs();
  expect(records.map(({ adminId, type, action, method, path }) => ({ adminId, type, action, method, path }))).toEqual(actions);
  expect(JSON.stringify(records)).not.toMatch(/PRIVATE-|旧模板标题|编辑后的标题/);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function request(url: string, actor: string | null, method: 'GET' | 'PUT', body?: string, headers?: Record<string, string>) {
  const response = await f.request(url, actor, method, body, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE-|notification_id|notification_template|system_log|SELECT |UPDATE |INSERT /);
  if (result.status !== 200) expect(result.data).toBeNull();
  if (result.status === 409) expect(response.status).toBe(409);
  return result;
}
async function form(channel: Channel): Promise<Entry> {
  const url = channel.path + '/' + channel.id;
  const result = await request(url + '/edit', role(channel), 'GET');
  expect(result.status).toBe(200);
  const { title, method, action, rules } = result.data as Form;
  expect(title).toContain(channel === mini ? '小程序' : '公众号');
  expect(method).toBe('PUT');
  expect('/adminapi/' + action).toBe(url);
  expect(rules.map(rule => rule.field)).toEqual(fields);
  expect(rules[0]).toMatchObject({ type: 'hidden', value: expect.stringMatching(/^[0-9a-f]{64}$/u) });
  const values = Object.fromEntries(rules.map(rule => [rule.field, rule.value]));
  const row = expected.find(item => item.id === channel.id)!;
  expect(values).toEqual({ version: expect.any(String), title: row.title, mark: row.mark, status: row.status,
    tempid: '', content: '', example: '', clear_content: 0, clear_example: 0 });
  return { action, method, values };
}
function submit(channel: Channel, entry: Entry, changes: object = {}) {
  return request('/adminapi/' + entry.action, role(channel), entry.method, JSON.stringify({ ...entry.values, ...changes }));
}
async function save(channel: Channel, entry: Entry, changes: object, persisted: Partial<typeof template.$inferSelect>) {
  const { id, type } = channel;
  const result = await submit(channel, entry, changes);
  const row = expected.find(item => item.id === id)!;
  Object.assign(row, persisted);
  const data = { id, type, status: row.status };
  expect(result.status).toBe(200);
  expect(result.data).toEqual(data);
  expect(await rows()).toEqual(expected);
  actions.push({ adminId: 8100 + type, method: 'PUT', type: 'template_write', path: channel.path + '/:id', action: JSON.stringify(data) });
  const next = await form(channel);
  expect(next.values.version).not.toBe(entry.values.version);
  return next;
}

it('submits each real form, preserves hidden data and numeric imports, then replaces and clears only explicit fields', async () => {
  for (const channel of channels) {
    const original = await form(channel);
    const rename = { title: '编辑后的标题' };
    const renamed = await save(channel, original, rename, rename);
    expect((await submit(channel, original, { status: 1 })).status).toBe(409);
    const update = { tempid: 'PRIVATE-new-provider', content: 'PRIVATE-new\nmapping', example: 'PRIVATE-new-sample', status: 1 };
    const changed = await save(channel, renamed, update, update);
    const cleared = await save(channel, changed, { clear_content: '1' }, { content: '' });
    await save(channel, cleared, { clear_example: true, status: '0' }, { example: '', status: 0 });
  }
});

it('preserves a nullable mapping and blocks activation until an absent provider ID is supplied', async () => {
  for (const channel of channels) {
    await f.db.update(template).set({ content: null, tempid: '' }).where(eq(template.id, channel.id));
    const row = expected.find(item => item.id === channel.id)!;
    row.content = null;
    row.tempid = '';
    const entry = await form(channel);
    expect((await submit(channel, entry, { status: 1 })).status).toBe(409);
    const replacement = { status: 1, tempid: 'PRIVATE-added' };
    const activated = await save(channel, entry, replacement, replacement);
    await save(channel, activated, { clear_content: 1 }, { content: '' });
  }
});

it('returns a receipt without touching the table or audit on a same-value submission', async () => {
  await f.exec("CREATE FUNCTION forbid_update() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'unexpected update'; END$$;" +
    'CREATE TRIGGER protect_rows BEFORE UPDATE ON notification_template FOR EACH ROW EXECUTE FUNCTION forbid_update()');
  try {
    for (const channel of channels) {
      const entry = await form(channel);
      expect(await submit(channel, entry)).toMatchObject({ status: 200, data: { id: channel.id, type: channel.type, status: 0 } });
      expect(await form(channel)).toEqual(entry);
    }
  } finally { await f.exec('DROP TRIGGER protect_rows ON notification_template; DROP FUNCTION forbid_update()'); }
});

it('requires both live grants on the form and update without inferring either from a copied numeric menu', async () => {
  for (const channel of channels) {
    const other = channel === mini ? official : mini;
    const { values } = await form(channel);
    for (const verb of ['GET', 'PUT'] as const) {
      const path = channel.path + '/' + channel.id + (verb === 'GET' ? '/edit' : '');
      const body = verb === 'GET' ? undefined : JSON.stringify({ ...values, title: '编辑后的标题' });
      expect(requiredAdminPermission(verb, path)).toBe(manage);
      if (verb === 'GET') {
        expect(requiredAdminPermission('HEAD', path)).toBe(manage);
        const head = await f.request(path, role(channel), 'HEAD');
        expect(head.headers.get('cache-control')).toBe('private, no-store');
        expect(await head.text()).toBe('');
      }
      for (const actor of [null, 'customer', manage, channel.view, role(other), adjacent, numeric, manage + ',' + numeric, channel.view + ',' + numeric]) {
        expect((await request(path, actor, verb, body)).status, path + ' ' + actor)
          .toBe(actor === null ? ApiErrorCode.ERR_LOGIN : actor === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
      }
      expect((await f.request(path.replace('/adminapi/', '/api/admin/'), role(channel), verb, body)).status).toBe(404);
    }
  }
});

it('checks each grant inside the snapshot and update transaction after successful middleware admission', async () => {
  for (const channel of channels) {
    const entry = await form(channel);
    const db = f.session.container.db, run = db.transaction.bind(db);
    for (const rules of [manage, channel.view]) {
      for (const action of [() => request(channel.path + '/' + channel.id + '/edit', role(channel), 'GET'),
        () => submit(channel, entry, { status: 1 }), () => submit(channel, entry)]) {
        const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
          await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100 + channel.type));
          return run(callback);
        });
        try {
          expect((await action()).status).toBe(ApiErrorCode.ERR_AUTH);
          expect(gate).toHaveBeenCalledOnce();
        } finally {
          gate.mockRestore();
          await f.db.update(systemRole).set({ rules: role(channel) }).where(eq(systemRole.id, 8100 + channel.type));
        }
      }
    }
  }
});

it('isolates legacy_type and rejects malformed, ambiguous and noncanonical requests', async () => {
  for (const channel of channels) {
    const actor = role(channel), url = channel.path + '/' + channel.id;
    const { values } = await form(channel);
    const json = JSON.stringify(values);
    for (const [verb, suffix, body] of [['GET', '/edit', undefined], ['PUT', '', json]] as const) {
      for (const id of [channel === mini ? official.id : mini.id, 215, 216, 999]) {
        expect((await request(channel.path + '/' + id + suffix, actor, verb, body)).status).toBe(404);
      }
      for (const id of ['0', '01', '-1', '%31', '2147483648']) {
        expect((await request(channel.path + '/' + id + suffix, actor, verb, body)).status).toBe(400);
      }
      expect((await request(url + suffix + '?type=0', actor, verb, body)).status).toBe(400);
    }
    expect((await request(url + '/edit', actor, 'GET', undefined, { 'content-length': '1' })).status).toBe(400);
    expect((await request(url, actor, 'PUT', json, { 'content-type': 'text/plain' })).status).toBe(400);
    expect((await request(url, actor, 'PUT', ' '.repeat(96 * 1024) + json)).status).toBe(400);
    for (const body of [undefined, '[]', 'null', '{', '{"t\\u0069tle":"ignored",' + json.slice(1)]) {
      expect((await request(url, actor, 'PUT', body)).status).toBe(400);
    }
  }
});

it('requires exactly the complete edit form, validates replacements and refuses direct numeric retargeting', async () => {
  for (const channel of channels) {
    const entry = await form(channel);
    for (const patch of [
      ...fields.map(field => ({ [field]: undefined })),
      { version: 'A'.repeat(64) }, { version: 'a'.repeat(63) }, { id: channel.id }, { legacy_type: channel.type },
      { type: channel.type }, { notification_id: 1 }, { kid: 'changed' }, { name: 'alias' }, { tempkey: channel.mark },
      { title: '' }, { title: 'x'.repeat(129) }, { mark: '3098' }, { mark: 'invalid mark' }, { mark: 'x'.repeat(129) },
      { status: 2 }, { clear_content: -1 }, { clear_example: 'on' }, { tempid: 'x'.repeat(101) }, { tempid: '   ' },
      { example: null }, { example: 'x'.repeat(301) }, { content: 'x'.repeat(4001) }, { content: 'bad\u0000text' },
      { content: 'PRIVATE-new', clear_content: 1 }, { example: 'PRIVATE-new', clear_example: 1 },
    ]) {
      expect((await submit(channel, entry, patch)).status, Object.keys(patch).join(',')).toBe(400);
    }
  }
});

it('detects changes even to unreturned fields, and cannot reuse another row’s version', async () => {
  for (const channel of channels) {
    const entry = await form(channel);
    await f.db.update(template).set({ kid: 'PRIVATE-edited-outside' }).where(eq(template.id, channel.id));
    expected.find(row => row.id === channel.id)!.kid = 'PRIVATE-edited-outside';
    expect((await submit(channel, entry, { status: 1 })).status).toBe(409);
    const fresh = await form(channel);
    expect(fresh.values.version).not.toBe(entry.values.version);
    const other = await form(channel === mini ? official : mini);
    expect((await submit(channel, fresh, { version: other.values.version })).status).toBe(409);
  }
});

it('normalizes the mini group-success alias and refuses collisions with enabled sources', async () => {
  const group = { mark: 'order_user_groups_success' };
  const routine = await form(mini), wechat = await form(official);
  expect((await submit(official, wechat, group)).status).toBe(400);
  expect((await submit(official, wechat, { mark: 'other_notice', status: 1 })).status).toBe(409);
  expect((await submit(mini, routine, { ...group, status: 1 })).status).toBe(409);
  const disabled = await save(mini, routine, group, { mark: '3098' });
  expect((await submit(mini, disabled, { status: 1 })).status).toBe(409);
  await f.db.update(template).set({ status: 0 }).where(eq(template.id, 213));
  expected.find(item => item.id === 213)!.status = 0;
  await save(mini, disabled, { status: 1 }, { status: 1 });
});

it('rolls back edits and audit together on missing or tampered audit, unexpected post-write data or lost authority', async () => {
  const probes: [string, number][] = [
    ['RETURN NULL;', 500],
    ["NEW.action := 'PRIVATE-overwrite'; RETURN NEW;", 500],
    ["UPDATE notification_template SET kid='PRIVATE-changed' WHERE id=(NEW.action::jsonb->>'id')::int; RETURN NEW;", 500],
    ["UPDATE system_role SET rules='notification.manage' WHERE id=NEW.admin_id; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ];
  const roles = await f.db.select().from(systemRole).orderBy(systemRole.id);
  for (const [statement, code] of probes) {
    await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + statement +
      ' END$$; CREATE TRIGGER fail_audit BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION interfere()');
    try {
      for (const channel of channels) {
        const entry = await form(channel);
        expect((await submit(channel, entry, { title: '编辑后的标题', tempid: 'PRIVATE-new' })).status).toBe(code);
        expect(await rows()).toEqual(expected);
        expect(await logs()).toEqual([]);
        expect(await f.db.select().from(systemRole).orderBy(systemRole.id)).toEqual(roles);
      }
    } finally { await f.exec('DROP TRIGGER fail_audit ON system_log; DROP FUNCTION interfere()'); }
  }
});
