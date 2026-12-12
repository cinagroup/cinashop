import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContainerFromDb, type DbClient } from '@/lib/di';
import { memberRight, memberShip, systemAdmin, systemAttachment, systemMenus, systemRole } from '@/models/schema';
import { membershipRightVersion, type MembershipRightAuthorPage } from '@/services/admin/AdminMembershipRightAuthorService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));

const save = '/adminapi/user/member_right/save/', content = '/adminapi/user/member/save/content/';
const manager = 'paid_membership.manage', reader = 'paid_membership.view', foreign = 'user.manage,attachment.manage', numeric = '9921,9922';
const create = {
  author: 1, version: 'absent', right_type: 'offline', title: '到店付款', show_title: '到店',
  image: '/api/assets/101', explain: '到店折扣', number: 80, sort: 9, status: 1,
};

describe('author-only writes on the original Admin membership right endpoints', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    rights: await f.db.select().from(memberRight).orderBy(memberRight.id),
    files: await f.db.select().from(systemAttachment).orderBy(systemAttachment.attId),
    plans: await f.db.select().from(memberShip),
  });
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network request'));
    f = await adminLegacyHttp([memberRight, systemAttachment, memberShip], [manager, reader, foreign, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([
      { id: 9921, authType: 2, type: 1, methods: 'POST', apiUrl: save + '<id>' },
      { id: 9922, authType: 2, type: 1, methods: 'POST', apiUrl: content + '501' },
    ]);
    await f.db.insert(memberShip).values({ id: 701, title: '不可改套餐', type: 'month', vipDay: 30, price: '20.00' });
    const platform = { type: 1, relationId: 0, moduleType: 1, fileType: 1, imageType: 8, attType: 'image/png' };
    await f.db.insert(systemAttachment).values([
      { ...platform, attId: 101, name: 'attachments/admin/1/right.png', attDir: '/api/assets/101' },
      { ...platform, attId: 102, name: 'attachments/supplier/9/right.png', attDir: '/api/assets/102', type: 4, relationId: 9 },
      { ...platform, attId: 103, name: 'attachments/user/11/right.png', attDir: '/api/assets/103', type: 3, relationId: 11, moduleType: 3 },
      { ...platform, attId: 104, name: 'attachments/admin/9/right.png', attDir: '/api/assets/104' },
      { ...platform, attId: 105, name: 'attachments/admin/1/right.svg', attDir: '/api/assets/105', attType: 'image/svg+xml' },
      { ...platform, attId: 106, name: 'attachments/admin/1/right.jpg', attDir: '/api/assets/106' },
    ]);
  }, 30_000);
  beforeEach(async () => {
    await f.db.delete(memberRight);
    await f.db.insert(memberRight).values([
      { id: 501, rightType: 'integral', title: '双倍积分', showTitle: '积分奖励', number: 2, image: '/api/assets/101',
        content: '<p>历史正文</p>', explain: '活动期内', sort: 7, status: 1 },
      { id: 502, rightType: 'sign', title: '历史签到', showTitle: '历史显示名超过八个字', number: 0,
        image: '/api/assets/102?expires=123&signature=old', content: null, status: 0 },
    ]);
    session.mockClear(); f.session.close.mockClear();
  });
  afterEach(() => {
    expect(fetch).not.toHaveBeenCalled();
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function read(id = 501) {
    const response = await f.request('/adminapi/member/right?author=1', reader);
    const body = await response.json<{ status: number; data: MembershipRightAuthorPage }>();
    expect(body.status).toBe(200);
    return body.data.list.find(row => row.id === id)!;
  }
  async function post(path: string, payload: unknown, role: string | null = manager, headers?: Record<string, string>) {
    const response = await f.request(path, role, 'POST', typeof payload === 'string' ? payload : JSON.stringify(payload), headers);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const result = await response.json<{ status: number; msg: string; data: { id: number; version: string } }>();
    if (result.status !== 200) expect(result.data).toBeNull();
    return result;
  }

  it('isolates both actions from ordinary users, readers, broad user/attachment management and numeric API menus', async () => {
    const before = await snapshot();
    for (const path of [save + '0', save + '501', content + '501']) {
      expect(requiredAdminPermission('POST', path)).toBe(manager);
      for (const method of ['GET','HEAD','PUT','DELETE']) expect(requiredAdminPermission(method, path)).toBeNull();
      for (const role of [null, 'customer', reader, foreign, numeric]) {
        const expected = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
        expect((await post(path, create, role)).status).toBe(expected);
      }
      expect((await f.request(path.replace('/adminapi/', '/api/admin/'), manager, 'POST', JSON.stringify(create))).status).toBe(404);
    }
    expect(requiredAdminPermission('POST', content + '0')).toBeNull();
    for (const path of [content + '0', ...[save, content].flatMap(prefix =>
      ['0501', '%35%30%31', '-1', '2147483648', '501?id=502', '501?author=1'].map(id => prefix + id))])
      expect((await post(path, create)).status).toBe(400);
    expect(session).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });

  it('creates only a complete absent-version definition and keeps introductions separate from metadata and status', async () => {
    const before = await snapshot();
    for (const bad of [{ ...create, author: undefined }, { ...create, version: '0'.repeat(64) }, { ...create, image: '' },
      { ...create, number: 101 }, { ...create, status: undefined }, { ...create, content: '<p>unexpected</p>' }])
      expect((await post(save + '0', bad)).status).toBe(400);
    expect(await snapshot()).toEqual(before);
    const created = await post(save + '0', create), { id, version } = created.data;
    expect(created).toEqual({ status: 200, msg: '权益保存成功', data: { id, version: expect.stringMatching(/^[a-f0-9]{64}$/u) } });
    const first = await read(id);
    expect(first).toMatchObject({ id, version, right_type: 'offline', show_title: '到店', number: 80, status: 1, content: '' });
    expect((await snapshot()).rights.find(row => row.id === id)?.content).toBeNull();
    const changed = await post(save + id, { author: 1, version, number: 90, show_title: '新标题', image: first.image_preview });
    expect(changed.status).toBe(200); expect(changed.data.version).not.toBe(version);
    const fresh = await read(id);
    expect(fresh).toMatchObject({ number: 90, show_title: '新标题', version: changed.data.version, image: '/api/assets/101' });
    const committed = await snapshot();
    for (const [path, input] of [[save, { status: 0 }], [save, { title: '过期' }], [content, { content: '<p>过期</p>' }]] as const)
      expect((await post(path + id, { author: 1, version, ...input })).status).toBe(409);
    expect(await snapshot()).toEqual(committed);
    expect((await post(save + id, { author: 1, version: fresh.version, status: 0 })).status).toBe(200);
    const after = await snapshot();
    expect(after).toEqual({ ...committed, rights: committed.rights.map(row => row.id === id ? { ...row, status: 0 } : row) });
    expect(after.files).toEqual(before.files); expect(after.plans).toEqual(before.plans);
  });

  it('rejects ambiguous, oversized and non-author inputs without falling back to the unversioned writer', async () => {
    const before = await snapshot(), { version } = await read(), base = { author: 1, version };
    for (const path of [save, content]) {
      const fields = path === save ? { title: '不可覆盖' } : { content: '<p>不可覆盖</p>' };
      const valid = { ...base, ...fields }, text = JSON.stringify(valid);
      for (const invalid of [fields, { ...fields, author: 1 }, { ...valid, author: '1' }, { ...valid, author: 0 },
        { ...valid, version: 'absent' }, { ...valid, version: 'A'.repeat(64) }, { ...valid, id: 502 },
        { ...valid, actor_id: 1 }, { ...valid, status: 0 }, { ...valid, image_preview: '/api/assets/101' },
        text.replace('"author":1', '"author":0,"au\\u0074hor":1'), text.replace('"author":1', '"author":1.00000000000000001'),
        text.padEnd(256 * 1024 + 1), '{}', '[]', '{bad'])
        expect((await post(path + '501', invalid)).status).toBe(400);
      expect((await post(path + '501', valid, manager, { 'Content-Type': 'text/plain' })).status).toBe(400);
      expect((await post(path + '501', valid, manager, { 'Content-Encoding': 'gzip' })).status).toBe(400);
      expect((await post(path + '999', valid)).status).toBe(404);
    }
    for (const patch of [{ number: '2' }, { status: true }, { sort: 1.5 }, { number: 0 }, { show_title: '显示名不得超过八个字' },
      { content: '不应接受' }, { explain: '简介也不得超过八个字' }])
      expect((await post(save + '501', { ...base, ...patch })).status).toBe(400);
    for (const invalid of ['<script>bad()</script>', 'x'.repeat(200_001), '字'.repeat(90_000)])
      expect((await post(content + '501', { ...base, content: invalid })).status).toBe(400);
    expect(await snapshot()).toEqual(before);
  });

  it('checks locked image/video ownership, strips copied tickets and stores only sanitized presentation HTML', async () => {
    const before = await snapshot(), current = await read(), base = { author: 1, version: current.version };
    for (const id of [102, 103, 104, 105, 106, 999]) {
      const image = '/api/assets/' + id;
      expect((await post(save + '501', { ...base, image, title: '不可部分保存' })).status).toBe(400);
      expect((await post(content + '501', { ...base, content: '<p><img src="' + image + '?expires=1&amp;signature=x"></p>' })).status).toBe(400);
    }
    expect((await post(content + '501', { ...base, content: '<p>介绍</p><video src="/api/assets/101"></video>' })).status).toBe(400);
    expect(await snapshot()).toEqual(before);
    const html = '<h3 style="color:red;font-size:24px">介绍</h3><img src="' + current.image_preview
      + '" onerror="bad()"><script>bad()</script>';
    const result = await post(content + '501', { ...base, content: html });
    expect(result).toMatchObject({ status: 200, msg: '权益内容保存成功', data: { id: 501 } });
    const after = await snapshot(), stored = after.rights[0].content!;
    expect(stored).toContain('color:red'); expect(stored).toContain('src="/api/assets/101"');
    expect(stored).not.toMatch(/signature=|expires=|script|onerror|bad\(\)/u);
    expect(after).toEqual({ ...before, rights: [{ ...before.rights[0], content: stored }, before.rights[1]] });
    const edited = await read();
    expect(edited.version).toBe(result.data.version); expect(edited.content_preview).toContain('signature=');
    expect((await post(save + '501', { ...base, status: 0 })).status).toBe(409);
  });

  it('keeps unmodified legacy private bytes and null content intact and compares a hidden column change', async () => {
    const before = await snapshot(), old = await read(502), base = { author: 1, version: old.version };
    expect(old.image_preview).toBe('');
    expect((await post(save + '502', { ...base, show_title: old.show_title, number: 0, image: old.image })).data.version).toBe(old.version);
    expect((await post(content + '502', { ...base, content: '' })).data.version).toBe(old.version);
    expect(await snapshot()).toEqual(before);
    await f.db.update(memberRight).set({ addTime: 1700000001 }).where(eq(memberRight.id, 502));
    expect((await post(save + '502', { ...base, status: 1 })).status).toBe(409);
    expect((await post(content + '502', { ...base, content: '<p>介绍</p>' })).status).toBe(409);
    const changed = await read(502);
    expect((await post(save + '502', { author: 1, version: changed.version, title: '修订' })).status).toBe(200);
    expect((await snapshot()).rights[1]).toEqual({ ...before.rights[1], title: '修订', addTime: 1700000001 });
  });

  it('rechecks role and password after route admission, inside the live authority barrier', async () => {
    const initial = await snapshot(), version = membershipRightVersion(initial.rights[0]);
    const [role] = await f.db.select().from(systemRole).where(eq(systemRole.rules, manager));
    const [admin] = await f.db.select().from(systemAdmin).where(eq(systemAdmin.roles, String(role.id)));
    for (const action of ['revoke', 'password']) {
      const between = vi.fn(async () => {
        if (action === 'revoke') await f.db.update(systemRole).set({ rules: reader }).where(eq(systemRole.id, role.id));
        else await f.db.update(systemAdmin).set({ pwd: 'synthetic-changed' }).where(eq(systemAdmin.id, admin.id));
      });
      const transaction = async (run: Parameters<DbClient['transaction']>[0]) => {
        await between();
        return f.db.transaction(run);
      };
      const container = createContainerFromDb(new Proxy(f.db, { get(target, key) {
        return key === 'transaction' ? transaction : Reflect.get(target, key);
      } }));
      session.mockReturnValueOnce({ ...f.session, container });
      try {
        const result = action === 'revoke'
          ? await post(save + '501', { author: 1, version, status: 0 })
          : await post(content + '501', { author: 1, version, content: '<p>不应写入</p>' });
        expect(between).toHaveBeenCalledOnce();
        expect(result.status).toBe(action === 'revoke' ? ApiErrorCode.ERR_AUTH : ApiErrorCode.ERR_EXPIRED);
        expect(await snapshot()).toEqual(initial);
      } finally {
        await f.db.update(systemRole).set({ rules: role.rules }).where(eq(systemRole.id, role.id));
        await f.db.update(systemAdmin).set({ pwd: admin.pwd }).where(eq(systemAdmin.id, admin.id));
      }
    }
  });

  it('rolls back both operations if the target write fails and hides internal SQL details', async () => {
    const before = await snapshot(), { version } = await read();
    await f.exec("CREATE FUNCTION fail_right() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'private-write-marker'; END; $$");
    await f.exec('CREATE TRIGGER right_error AFTER UPDATE ON member_right FOR EACH ROW EXECUTE FUNCTION fail_right()');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [path, patch] of [[save, { number: 3, title: '交易回滚' }], [content, { content: '<p>更新介绍</p>' }]] as const) {
        expect(await post(path + '501', { author: 1, version, ...patch })).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null });
        expect(await snapshot()).toEqual(before);
      }
    } finally { quiet.mockRestore(); await f.exec('DROP TRIGGER right_error ON member_right'); }
  });
});
