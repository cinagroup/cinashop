import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { legacyCategory, storeServiceSpeechcraft, systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const speech = '/adminapi/app/wechat/speechcraft', category = speech + 'cate';
const current = '/adminapi/wechat/speechcraft';
const manager = 'speechcraft.manage', viewer = 'speechcraft.view', unrelated = 'service.manage,wechat_content.manage,wechat_qrcode.manage';
const actions = [
  ['POST', speech], ['PUT', speech + '/:id'], ['DELETE', speech + '/:id'],
  ['POST', category], ['PUT', category + '/:id'], ['DELETE', category + '/:id'],
] as const;
const menus = actions.map(([methods, path], index) => ({
  id: 9301 + index, authType: 2, apiUrl: path.replace(':id', '<id>'), methods,
}));
const numeric = menus.map(row => row.id).join(',');

describe('legacy Admin public speechcraft and category mutations on isolated PostgreSQL', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    categories: await f.db.select().from(legacyCategory).orderBy(legacyCategory.id),
    phrases: await f.db.select().from(storeServiceSpeechcraft).orderBy(storeServiceSpeechcraft.id),
  });
  let original: Awaited<ReturnType<typeof snapshot>>;

  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected external I/O'));
    f = await adminLegacyHttp([legacyCategory, storeServiceSpeechcraft], [manager, viewer, unrelated, numeric, '9400']);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([...menus, {
      id: 9400, authType: 2, apiUrl: 'wechat/speechcraft', methods: 'GET',
    }]);
    await f.db.insert(legacyCategory).values([
      { id: 31, name: 'Platform', ownerId: 0, type: 0, group: 1 },
      { id: 32, name: 'Private', ownerId: 7, type: 0, group: 1 },
      { id: 33, name: 'Other type', ownerId: 0, type: 1, group: 1 },
      { id: 34, name: 'Other group', ownerId: 0, type: 0, group: 2 },
    ]);
    await f.db.insert(storeServiceSpeechcraft).values([
      { id: 41, kefuId: 0, cateId: 31, title: 'Public phrase', message: 'Welcome' },
      { id: 42, kefuId: 7, cateId: 32, title: 'Private phrase', message: 'Personal' },
    ]);
    original = await snapshot();
  }, 30_000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(async () => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(await snapshot()).toEqual(original);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function write(method: string, path: string, body?: unknown, role: string | null = manager, headers?: Record<string, string>) {
    const response = await f.request(path, role, method, typeof body === 'string' ? body : JSON.stringify(body), headers);
    expect(response.status, path).toBe(200);
    expect(response.headers.get('cache-control'), path).toBe('private, no-store');
    return response.json<{ status: number; msg: string; data: { id: number } | null }>();
  }
  async function read(path: string) {
    return (await f.request(path, viewer)).json();
  }

  it.each(actions)('requires speechcraft.manage before any Admin session for %s %s', async (verb, pattern) => {
    const path = pattern.replace(':id', pattern.startsWith(category) ? '31' : '41');
    for (const target of [pattern, path]) expect(requiredAdminPermission(verb, target)).toBe(manager);
    for (const role of [null, 'customer', viewer, unrelated, numeric, '9400']) {
      const data = verb === 'DELETE' ? undefined : path.startsWith(category) ? { name: 'Forbidden' } : { message: 'Forbidden' };
      const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect(await write(verb, path, data, role)).toMatchObject({ status, data: null });
    }
    const alias = path.replace('/adminapi/', '/api/admin/');
    expect(requiredAdminPermission(verb, alias)).toBeNull();
    expect((await f.request(alias, manager, verb)).status).toBe(404);
    expect(session).not.toHaveBeenCalled();
  });

  it('writes public rows, reads them through both contracts and preserves an unchanged orphan category', async () => {
    const created = await write('POST', category, { name: '  Returns  ', sort: '6' });
    expect(created).toEqual({ status: 200, msg: '添加分类成功', data: { id: expect.any(Number) } });
    const cid = created.data!.id;
    expect(await read(category + '/' + cid)).toMatchObject({ data: { id: cid, name: 'Returns', sort: 6 } });
    expect(await write('PUT', category + '/' + cid, { name: ' Refunds ', sort: 7 }))
      .toEqual({ status: 200, msg: '修改分类成功', data: { id: cid } });
    expect(await read(current + '/categories')).toMatchObject({ data: [{ id: cid, name: 'Refunds', sort: 7 }, { id: 31 }] });
    const data = { cate_id: String(cid), title: null, message: ' Personal ', sort: 4 };
    const phrase = await write('POST', speech, data);
    expect(phrase).toEqual({ status: 200, msg: '创建话术成功', data: { id: expect.any(Number) } });
    const id = phrase.data!.id;
    expect(await read(current + '/' + id)).toMatchObject({ data: { id, kefu_id: 0, cate_id: cid, title: '', message: 'Personal', sort: 4 } });
    const updated = { ...data, title: 'Refund', message: 'Please check\nyour order' };
    expect(await write('PUT', speech + '/' + id, updated)).toEqual({ status: 200, msg: '修改成功', data: { id } });
    expect(await write('DELETE', category + '/' + cid)).toEqual({ status: 200, msg: '删除分类成功', data: null });
    expect(await read(category + '/' + cid)).toMatchObject({ status: 404, data: null });
    const orphan = await read(speech + '/' + id + '/edit');
    expect(orphan).toEqual(await read(current + '/' + id));
    expect(orphan).toMatchObject({ data: { cate_id: cid, title: updated.title, message: updated.message } });
    expect(await write('PUT', speech + '/' + id, { ...updated, sort: 0 })).toMatchObject({ status: 200, data: { id } });
    expect(await write('POST', speech, { cate_id: cid, message: 'No new orphans' })).toMatchObject({ status: 400, data: null });
    expect(await write('DELETE', speech + '/' + id)).toEqual({ status: 200, msg: '删除成功', data: null });
    expect(await read(current + '/' + id)).toMatchObject({ status: 404, data: null });
    expect(await write('DELETE', speech + '/' + id)).toMatchObject({ status: 404, data: null });
  });

  it('refuses cross-owner, cross-type, missing, and duplicate writes without changing other rows', async () => {
    for (const id of [32, 33, 34, 999]) {
      expect(await write('PUT', category + '/' + id, { name: 'Invalid' })).toMatchObject({ status: 404, data: null });
      expect(await write('DELETE', category + '/' + id)).toMatchObject({ status: 404, data: null });
      expect(await write('POST', speech, { message: 'Wrong category', cate_id: id })).toMatchObject({ status: 400 });
      expect(await write('PUT', speech + '/41', { message: 'Wrong category', cate_id: id })).toMatchObject({ status: 400 });
    }
    for (const id of [42, 999]) {
      expect(await write('PUT', speech + '/' + id, { message: 'Invalid' })).toMatchObject({ status: 404, data: null });
      expect(await write('DELETE', speech + '/' + id)).toMatchObject({ status: 404, data: null });
    }
    expect(await write('POST', category, { name: ' Platform ' })).toMatchObject({ status: 400, data: null });
    expect(await write('POST', speech, { message: ' Welcome ' })).toMatchObject({ status: 400, data: null });
  });

  it('rejects malformed and overridden paths before opening a session', async () => {
    for (const base of [speech, category]) {
      for (const id of ['0', '01', '%31', '2147483648', '1e2', '1?id=41']) {
        for (const verb of ['PUT', 'DELETE']) {
          expect(await write(verb, base + '/' + id)).toMatchObject({ status: 400, data: null });
        }
      }
      expect(await write('POST', base + '?owner_id=0')).toMatchObject({ status: 400, data: null });
    }
    expect(session).not.toHaveBeenCalled();
  });

  it('rejects duplicate, oversized, ill-typed and unexpected fields including owner selectors', async () => {
    for (const input of ['[]', 'null', '{', '{"message":"A","messa\\u0067e":"B"}', ' '.repeat(4096) + '{"message":"A"}',
      { title: 'Missing message' }, { message: '  ' }, { message: 'A', title: 'x'.repeat(101) }, { message: 'x'.repeat(256) },
      { message: 'A', id: 42 }, { message: 'A', kefu_id: 0 }, { message: '\u0000' }, { message: '\ud800' },
      ...[1.1, -1, 2147483648, '01', '1e2', true, [31], {}, null].map(cate_id => ({ message: 'A', cate_id }))]) {
      expect(await write('POST', speech, input)).toMatchObject({ status: 400, data: null });
    }
    for (const input of [{ name: ' ' }, { name: 'x'.repeat(256) }, { name: 'Name\n' }, { name: 'Name', sort: -1 },
      { name: 'Name', owner_id: 0 }, { name: 'Name', group: 1 }, { name: 'Name', type: 0 }, { name: 'Name', id: 31 }]) {
      expect(await write('PUT', category + '/31', input)).toMatchObject({ status: 400, data: null });
    }
    for (const path of [speech + '/41', category + '/31'])
      expect(await write('DELETE', path, {})).toMatchObject({ status: 400, data: null });
    expect(await write('POST', speech, { message: 'Wrong type' }, manager, { 'content-type': 'text/plain' })).toMatchObject({ status: 400 });
  });

  it('rolls back the entire transaction on a SQL failure and hides database details', async () => {
    await f.exec(`CREATE FUNCTION fail_synthetic_phrase() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE category SET sort=133 WHERE id=31; RAISE EXCEPTION 'synthetic write failure'; END $$;
      CREATE TRIGGER fail_synthetic_phrase AFTER UPDATE ON store_service_speechcraft FOR EACH ROW EXECUTE FUNCTION fail_synthetic_phrase()`);
    try {
      const failure = await write('PUT', speech + '/41', { title: 'After', message: 'Revised', cate_id: 31 });
      expect(failure).toMatchObject({ status: 500, data: null });
      expect(failure.msg).not.toContain('synthetic write failure');
    } finally {
      await f.exec('DROP TRIGGER fail_synthetic_phrase ON store_service_speechcraft; DROP FUNCTION fail_synthetic_phrase()');
    }
  });
});
