import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { systemAdmin, workChannelCode, workDepartment, workDepartmentCurrent, workGroupChatCurrent,
  workGroupChatMember, workGroupTemplate } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));

const prefix = '/adminapi/work/', view = 'enterprise_wechat.view', manage = 'enterprise_wechat.manage';
const unrelated = 'wechat_content.manage,config.manage', scoped = 'enterprise_wechat.view,config.view';
const paths = ['department', 'channel/code', 'group_chat/member?id=21', 'group_template_chat'];
type Page = { count: number; list: Record<string, unknown>[]; blocked_current_rows?: number };

describe('read-only legacy Work directories and group-target history', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No Work network'));
    f = await adminLegacyHttp([workChannelCode, workDepartment, workDepartmentCurrent, workGroupChatCurrent,
      workGroupChatMember, workGroupTemplate], [view, manage, unrelated, scoped]);
    open.mockReturnValue(f.session);
    // The shared in-memory DDL builder emits plain integer for the production identity.
    await f.exec('ALTER TABLE work_group_chat_current ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY');
    await f.db.update(systemAdmin).set({ relationId: 71 }).where(eq(systemAdmin.id, 8103));
    await f.db.insert(workChannelCode).values([
      { id: 11, name: '甲', type: 0, cateId: 1, status: 1, createTime: 10, userids: '["private-actor"]', configId: 'private-config' },
      { id: 12, name: '乙', type: 1, cateId: 2, status: 0, createTime: 11 },
      { id: 13, name: '甲', type: 0, cateId: 1, deleteTime: 50 },
    ]);
    await f.db.insert(workDepartment).values([
      { id: 1, corpId: 'corp-private-101', name: '甲公司', departmentId: 10, departmentLeader: '["private-actor"]' },
      { id: 2, corpId: 'corp-private-102', name: '乙公司', departmentId: 10 },
    ]);
    await f.db.insert(workGroupChatMember).values([
      { id: 31, groupId: 21, userid: 'user-private-001', unionid: 'union-private-001', status: 1, joinTime: 20 },
      { id: 32, groupId: 21, status: 0, joinTime: 10 },
      { id: 33, groupId: 22, status: 1, joinTime: 30 },
    ]);
    await f.db.insert(workGroupTemplate).values([
      { id: 41, type: 0, name: 'private-client', createTime: 100, updateTime: 100 },
      { id: 42, type: 1, name: '甲群发', createTime: 110, updateTime: 110, userids: '["private-actor"]',
        failMessage: 'private-recipient', failExternalUserid: 'private-client' },
      { id: 43, type: 1, name: '乙群发', createTime: 120, updateTime: 120 },
    ]);
  }, 30_000);
  afterAll(async () => {
    try {
      expect(fetch).not.toHaveBeenCalled();
      expect(f.session.close.mock.calls.length).toBe(open.mock.calls.length);
    } finally { vi.restoreAllMocks(); await f?.close(); }
  });
  async function request(suffix: string, role: string | null = view) {
    const response = await f.request(prefix + suffix, role);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const body = await response.json() as { status: number; data: Page | null };
    expect(JSON.stringify(body)).not.toContain('private-');
    return body;
  }
  async function read(suffix: string, role = view) {
    const body = await request(suffix, role);
    expect(body.status, suffix).toBe(200);
    expect(body.data).toMatchObject({ pii_display: 'masked', remote_write_authority: 'not_migrated_requires_idempotent_outbox' });
    return body.data!;
  }
  it.each(paths)('enforces platform Work grants and private responses for %s', async suffix => {
    expect(requiredAdminPermission('GET', prefix + suffix.split('?')[0])).toBe(view);
    for (const role of [null, 'customer', unrelated, scoped]) {
      const result = await request(suffix, role);
      expect(result.status).not.toBe(200);
      expect(result.data).toBeNull();
    }
  });
  it('keeps channel scope, explicit type zero, global search, and deleted rows separate', async () => {
    expect(await read('channel/code?cate_id=2')).toMatchObject({ count: 1, list: [{ id: 12 }] });
    expect(await read('channel/code?cate_id=2&type=0', manage)).toMatchObject({ count: 1, list: [{ id: 11 }] });
    expect(await read('channel/code?cate_id=2&name=甲')).toMatchObject({ count: 1, list: [{ id: 11 }] });
    expect(await read('channel/code?limit=1&page=2')).toMatchObject({ count: 2, list: [{ id: 11 }] });
  });
  it('pins group sends to target 1, accepts only one time grammar, and withholds failure text', async () => {
    expect(await read('group_template_chat')).toMatchObject({ count: 2, list: [{ id: 43 }, { id: 42 }] });
    for (const range of ['time[]=105&time[]=115', 'time[0]=105&time[1]=115']) {
      const history = await read('group_template_chat?type=1&' + range);
      expect(history).toMatchObject({ count: 1, list: [{ id: 42, has_failure_detail: true }] });
      expect(history.list[0]).not.toHaveProperty('fail_message');
    }
  });
  it('filters and masks one group and respects the existing current-data cutover', async () => {
    expect(await read('group_chat/member?id=21&limit=1')).toMatchObject({ count: 2, list: [{ id: 31, group_id: 21 }] });
    expect(await read('group_chat/member?group_id=21&status=0')).toMatchObject({ count: 1, list: [{ id: 32 }] });
    await f.db.insert(workGroupChatCurrent).values({ corpId: 'corp-first', chatId: 'current' });
    expect(await read('group_chat/member?id=21')).toMatchObject({ count: 0, blocked_current_rows: 1, list: [] });
  });
  it('limits the current department guard to the requested corporation and masks leaders', async () => {
    expect(await read('department?corp_id=corp-private-101')).toMatchObject({ count: 1, list: [{ id: 1, department_id: 10 }] });
    await f.db.insert(workDepartmentCurrent).values({ corpId: 'corp-private-101', departmentId: 10 });
    expect(await read('department?corp_id=corp-private-101')).toMatchObject({ count: 0, blocked_current_rows: 1, list: [] });
    expect(await read('department?corp_id=corp-private-102')).toMatchObject({ count: 1, list: [{ id: 2 }] });
  });
  it('fails closed on malformed, ambiguous, or wider filters', async () => {
    for (const suffix of ['department?corp_id=', 'department?corp_id=a&corp_id=b', 'channel/code?limit=101',
      'channel/code?page=0', 'channel/code?name=a&keyword=b', 'channel/code?status=%ff', 'channel/code?config_id=1',
      'group_chat/member', 'group_chat/member?group_id=3&id=4', 'group_chat/member?id=01', 'group_chat/member?id=2147483648',
      'group_template_chat?type=0', 'group_template_chat?type=all', 'group_template_chat?time[]=1&time=2',
      'group_template_chat?time[]=1&time[]=2&time[]=3', 'group_template_chat?page=1&page=2']) {
      const result = await request(suffix);
      expect(result.status, suffix).not.toBe(200);
      expect(result.data).toBeNull();
    }
  });
});
