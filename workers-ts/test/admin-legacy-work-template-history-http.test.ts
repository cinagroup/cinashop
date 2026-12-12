import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { systemAdmin, systemMenus, systemRole, workGroupTemplate as template } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));

const clients = '/adminapi/work/group_template/', chats = '/adminapi/work/group_template_chat/';
const detail = 'work_history.view', view = 'enterprise_wechat.view', manage = 'enterprise_wechat.manage';
const both = detail + ',' + view, author = detail + ',' + manage;
const menus = [clients, chats].map((path, i) => ({ id: 1900050430 + i, type: 1, access: 1, authType: 2,
  apiUrl: path + '<id>', methods: 'GET', uniqueAuth: detail }));
const numeric = menus.map(row => row.id).join(',');
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = () => f.db.select().from(template).orderBy(template.id);
let original: Awaited<ReturnType<typeof snapshot>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external messages'));
  f = await adminLegacyHttp([template], [both, author, detail, view, manage, numeric, manage + ',' + numeric]);
  await f.db.insert(systemMenus).values(menus);
  open.mockReturnValue(f.session);
  await f.db.insert(template).values([
    { id: 1, type: 0, name: '春季', clientType: 2, templateType: 1, sendType: 2, sendTime: 190,
      userids: '["PRIVATE-user","PRIVATE-user","PRIVATE-03"]', whereLabel: 'PRIVATE-A,PRIVATE-B', whereNotLabel: '[35]',
      whereTime: 'PRIVATE-filter', welcomeWords: '  春季\n 活动  ', failExternalUserid: '["PRIVATE-client"]',
      failMessage: 'PRIVATE-reason', createTime: 10, updateTime: 20 },
    { id: 2, type: 1, name: '展会', userids: 'PRIVATE-staff', welcomeWords: '{"media_id":"PRIVATE-blob"}' },
    { id: 3, type: 2, name: 'PRIVATE-unknown' },
    { id: 4, type: 0, name: 'https://example.invalid/PRIVATE-secret', userids: '["PRIVATE",null]', whereLabel: '[', whereNotLabel: 'a,,b',
      failExternalUserid: 'x'.repeat(65537), welcomeWords: '🌲'.repeat(181) },
  ]);
  original = await snapshot();
}, 30000);
afterAll(async () => {
  try {
    expect(fetch).not.toHaveBeenCalled();
    expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
    expect(await snapshot()).toEqual(original);
  } finally { vi.restoreAllMocks(); await f?.close(); }
});
async function read(path: string, role: string | null = both) {
  const response = await f.request(path, role);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const result = await response.json() as { status: number; data: unknown };
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|fail_message|external_userid|media_id|where_time|userids/iu);
  return result;
}

it('requires an independent historical grant and the directory grant, without opening send operations', async () => {
  const keys = await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric);
  expect(keys).not.toContain(detail);
  for (const [base, path] of [[clients, clients + '1'], [chats, chats + '2']]) {
    for (const method of ['GET', 'HEAD']) {
      expect(requiredAdminPermission(method, base + ':id')).toBe(detail);
      expect(requiredAdminPermission(method, path)).toBe(detail);
    }
    for (const role of [null, 'customer', detail, view, manage, numeric, manage + ',' + numeric])
      expect((await read(path, role)).status).toBe(role === null ? ApiErrorCode.ERR_LOGIN
        : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
    const head = await f.request(path, author, 'HEAD');
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), both)).status).toBe(404);
    expect((await read(path, author)).status).toBe(200);
  }
  await f.db.update(systemAdmin).set({ divisionId: 71 }).where(eq(systemAdmin.id, 8100));
  try {
    expect((await read(clients + '1')).status).toBe(ApiErrorCode.ERR_AUTH);
  } finally { await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100)); }
  for (const verb of ['PUT', 'DELETE']) {
    expect(requiredAdminPermission(verb, clients + ':id')).toBe(manage);
    expect(await (await f.request(clients + '1', manage, verb)).json()).toMatchObject({ status: 501, data: {
      catalog_authority: 'postgresql_imported_history', remote_write_authority: 'disabled',
      runtime_status: 'not_migrated_requires_idempotent_outbox',
    } });
    expect(await (await f.request(chats + '2', manage, verb)).json()).toMatchObject({ status: 501, data: null });
  }
});
it('reads a client send and a chat send by local id, with separate scopes and no recipient or failure text', async () => {
  const meta = { catalog_authority: 'postgresql_imported_history', remote_write_authority: 'not_migrated_requires_idempotent_outbox',
    pii_display: 'masked' };
  expect((await read(clients + '1')).data).toEqual({ ...meta, id: 1, type: 0, name: '春季', client_type: 2,
    template_type: 1, send_type: 2, send_time: 190, create_time: 10, update_time: 20,
    has_time_filter: true, has_failure_detail: true, assigned_member_count: 3, include_label_count: 2,
    exclude_label_count: 1, failed_recipient_count: 1, content_preview: '春季 活动', content_withheld: false, content_truncated: false });
  expect((await read(chats + '2')).data).toMatchObject({ ...meta, type: 1, name: '展会', assigned_member_count: 1,
    include_label_count: 0, exclude_label_count: 0, has_failure_detail: false, failed_recipient_count: 0,
    content_preview: '', content_withheld: true });
  for (const path of [clients + '2', chats + '1', clients + '3', chats + '3', chats + '500'])
    expect(await read(path)).toMatchObject({ status: 404, data: null });
});
it('distinguishes malformed and oversized history from empty selections and truncates by Unicode code point', async () => {
  expect((await read(clients + '4')).data).toMatchObject({ name: '', assigned_member_count: null, include_label_count: null,
    exclude_label_count: null, failed_recipient_count: null, has_failure_detail: true, content_truncated: true,
    content_preview: '🌲'.repeat(180) });
  for (const suffix of ['0', '01', '%31', '1?type=0', '1?group_id=2', '2147483648', '-1'])
    expect(await read(clients + suffix)).toMatchObject({ status: 400, data: null });
});
it('checks both live grants again inside the read transaction', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  for (const rules of [detail, view]) {
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
      return run(callback);
    });
    try {
      expect((await read(chats + '2')).status).toBe(ApiErrorCode.ERR_AUTH);
      expect(gate).toHaveBeenCalledOnce();
    } finally {
      gate.mockRestore();
      await f.db.update(systemRole).set({ rules: both }).where(eq(systemRole.id, 8100));
    }
  }
});
