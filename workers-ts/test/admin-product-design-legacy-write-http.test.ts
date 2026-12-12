import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemDise, systemLog, systemMenus } from '@/models/schema';
import { themeHash } from '@/services/content/ThemeReadService';
import { ApiErrorCode } from '@/utils/errors';
import { cloneProductDetailDesign } from '../../view/common/productDetailDesign';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: openSession }));

const detail = { ...cloneProductDetailDesign(), showReply: 0, menuList: [], isOpen: [3, 4, 5, 1, 2, 0] };
const designs = [
  { key: 'detail', template: 'product_detail', grant: 'product_detail_design', menu: 1594, limit: 8192, value: detail },
  { key: 'category', template: 'category', grant: 'product_category_style', menu: 1593, limit: 4096, value: { level: 3, index: 2 } },
] as const;
const apiMenu = '9601,9602', generic = 'dise.manage,config.manage,product.manage';
const revisionHeader = 'X-Admin-Revision', operationHeader = 'X-Admin-Operation-Id';
const headers = (revision: string) => ({ [revisionHeader]: revision, [operationHeader]: crypto.randomUUID() });

describe('old Admin product design wrappers and modern transaction receipts', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    templates: await f.db.select().from(systemDise).orderBy(systemDise.id),
    logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
  });
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected external I/O'));
    f = await adminLegacyHttp([systemDise, systemLog], [generic, apiMenu, ...designs.flatMap(({ grant, menu }) =>
      [grant + '.view', grant + '.manage', grant + '.manage,dise.view', String(menu)])]);
    openSession.mockReturnValue(f.session);
    for (const { key, menu } of designs) {
      await f.db.insert(systemMenus).values([
        { id: menu, type: 1, authType: 1, access: 1, menuPath: '/admin/setting/pages/product_' + key,
          uniqueAuth: 'admin-setting-pages-product_' + key },
        { id: key === 'category' ? 9601 : 9602, type: 1, authType: 2, access: 1, methods: 'POST',
          apiUrl: '/adminapi/diy/save_product_' + key },
      ]);
    }
  }, 30_000);
  beforeEach(async () => {
    await f.db.delete(systemLog); await f.db.delete(systemDise);
    await f.db.insert(systemDise).values({ id: 990, templateName: 'other', type: 3, value: '{"untouched":true}' });
    openSession.mockClear(); f.session.close.mockClear();
  });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(openSession.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  for (const { key, grant, template, menu, limit, value } of designs) {
    const manager = grant + '.manage', reader = grant + '.view', alternate = manager + ',dise.view';
    const other = key === 'detail' ? 'product_category_style.manage' : 'product_detail_design.manage';
    const get = '/adminapi/diy/get_product_' + key, save = '/adminapi/diy/save_product_' + key;
    const modern = '/adminapi/config/' + grant.replaceAll('_', '-');
    const field = 'product_' + key + '_diy', input = { [field]: value };
    const canonical = (revision: string) => key === 'detail'
      ? { operation: 'update', revision, value } : { operation: 'update', revision, ...value };
    const read = async (role = reader, path = get) => {
      const result = await f.request(path, role);
      expect(result.headers.get('Cache-Control')).toBe('private, no-store');
      const body = await result.json<{ status: number; data: unknown }>();
      expect(body.status).toBe(200);
      const revision = result.headers.get(revisionHeader);
      expect(revision).toMatch(/^[a-f0-9]{64}$/u);
      return { revision: revision!, data: body.data };
    };
    const submit = async (extra: Record<string, string>, body: unknown = input, role: string | null = manager, path = save) => {
      const result = await f.request(path, role, 'POST', typeof body === 'string' ? body : JSON.stringify(body), extra);
      expect(result.headers.get('Cache-Control')).toBe('private, no-store');
      const envelope = await result.json<{ status: number; msg: string; data: unknown }>();
      return { http: result.status, ...envelope };
    };
    const receipt = async (operationId: string, role = manager) => {
      const result = await f.request(modern + '/receipt/' + operationId, role);
      return { http: result.status, ...await result.json<{ status: number; data: unknown }>() };
    };

    it(key + ' enforces dedicated management, keeps page-only and numeric API menus read-only or unrelated', async () => {
      const before = await snapshot();
      for (const role of [null, 'customer', reader, String(menu), generic, apiMenu, other]) {
        const expected = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
        expect(await submit(headers('0'.repeat(64)), input, role)).toMatchObject({ http: 200, status: expected, data: null });
      }
      const alias = await f.request(save.replace('/adminapi/', '/api/admin/'), manager, 'POST', JSON.stringify(input), headers('0'.repeat(64)));
      expect(alias.status).toBe(404);
      expect(openSession).not.toHaveBeenCalled();
      const current = await read(String(menu));
      for (const mount of ['/adminapi', '/api/admin']) {
        const path = get.replace('/adminapi', mount);
        expect(await read(manager, path)).toEqual(current);
        const head = await f.request(path, reader, 'HEAD');
        expect(head.headers.get(revisionHeader)).toBe(current.revision); expect(await head.text()).toBe('');
      }
      expect(await snapshot()).toEqual(before);
    });

    it(key + ' rejects malformed or rounded values, duplicate wrappers, missing control headers and authority overrides', async () => {
      const before = await snapshot(), valid = headers((await read()).revision);
      const reject = async (extra: Record<string, string>, invalid: unknown = input, path = save) =>
        expect(await submit(extra, invalid, manager, path)).toMatchObject({ http: 200, status: 400, data: null });
      for (const extra of [{}, { ...valid, [revisionHeader]: '' }, { ...valid, [operationHeader]: '' },
        { ...valid, [revisionHeader]: 'A'.repeat(64) }, { ...valid, [operationHeader]: 'bad-id' },
        { ...valid, 'Content-Type': 'text/plain' }, { ...valid, 'Content-Encoding': 'gzip' }] as const) await reject(extra);
      const encoded = JSON.stringify(input);
      const pair = key === 'detail' ? '"replyNum":3' : '"level":3';
      for (const body of [[], {}, value, { [field]: null }, { [field]: [value] }, { [field]: { ...value, unknown: 1 } },
        { ...input, actor: 3 }, { ...input, revision: valid[revisionHeader] }, { ...input, operationId: valid[operationHeader] },
        { [field]: key === 'detail' ? { ...value, isOpen: [1, 1] } : { level: 3, index: 4 } },
        { [field]: key === 'detail' ? { ...value, showCart: true } : { level: '3', index: 1 } },
        encoded.slice(0, -1) + ',' + encoded.slice(1), encoded.replace(pair, pair + ',' + pair),
        encoded.replace(pair, pair + '.00000000000000001'), encoded.padEnd(limit + 1)]) await reject(valid, body);
      for (const suffix of ['?', '?revision=x', '?owner=1']) await reject(valid, input, save + suffix);
      expect(await snapshot()).toEqual(before);
    });

    it(key + ' creates once from a missing catalog, replays across APIs and isolates receipts by actor and payload', async () => {
      const { revision } = await read(), control = headers(revision), operationId = control[operationHeader];
      const result = await submit(control);
      const expected = { operation: 'update', operationId, id: expect.any(Number), payloadHash: await themeHash(canonical(revision)) };
      expect(result).toMatchObject({ http: 200, status: 200, data: expected });
      const committed = await snapshot();
      expect(committed.templates).toMatchObject([{ templateName: template, type: 3, status: 0, isShow: 0 }, { id: 990 }]);
      expect(committed.logs).toMatchObject([{ type: grant, method: 'POST', path: modern.slice('/adminapi'.length) + '/receipt/' + operationId }]);
      expect(await submit(control)).toEqual(result);
      const currentInput = { operationId, revision, ...(key === 'detail' ? { value } : value) };
      expect(await submit({}, currentInput, manager, modern + '/save')).toEqual(result);
      expect(await receipt(operationId)).toEqual({ http: 200, status: 200, msg: 'ok', data: result.data });
      expect(await receipt(operationId, alternate)).toMatchObject({ http: 404, status: 404, data: null });
      expect(await submit(control, input, alternate)).toMatchObject({ http: 200, status: 400, data: null });
      const updated = await read();
      expect(updated.data).toEqual(key === 'detail' ? input : value);
      expect(updated.revision).not.toBe(revision);
      expect(await submit({ ...control, [revisionHeader]: updated.revision })).toMatchObject({ http: 200, status: 400, data: null });
      const stale = headers(revision);
      expect(await submit(stale)).toMatchObject({ http: 409, status: 409,
        data: { operation: 'update', payloadHash: expected.payloadHash, operationId: stale[operationHeader], code: grant.toUpperCase() + '_STALE_VERSION' } });
      expect(await receipt(stale[operationHeader])).toMatchObject({ http: 404, data: null });
      expect(await snapshot()).toEqual(committed);
    });

    it(key + ' preserves safe private fields, rejects a broken catalog and leaves audit failures fully rolled back', async () => {
      await f.db.insert(systemDise).values({ id: 77, templateName: template, type: 3, status: 0, isShow: 0,
        content: 'fixture metadata', value: '{"opaque":{"keep":true}}' });
      const { revision } = await read(), control = headers(revision);
      const before = await snapshot();
      await f.exec("CREATE OR REPLACE FUNCTION reject_design() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture-private'; END; $$");
      await f.exec('CREATE TRIGGER reject_design_log AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION reject_design()');
      try {
        expect(await submit(control)).toEqual({ http: 200, status: 500, msg: '系统繁忙,请稍后再试', data: null });
        expect(await snapshot()).toEqual(before);
        expect(await receipt(control[operationHeader])).toMatchObject({ http: 404, data: null });
      } finally { await f.exec('DROP TRIGGER reject_design_log ON system_log'); }
      expect(await submit(control)).toMatchObject({ status: 200, data: { id: 77 } });
      const after = await snapshot();
      expect(after.templates[0]).toMatchObject({ id: 77, content: 'fixture metadata', status: 0, isShow: 0 });
      expect(JSON.parse(after.templates[0].value!)).toEqual({ ...value, opaque: { keep: true } });
      expect(after.templates[1]).toEqual(before.templates[1]);
      expect((await read()).data).toEqual(key === 'detail' ? input : value);
      await f.db.update(systemDise).set({ value: '{broken' }).where(eq(systemDise.id, 77));
      const corrupt = await snapshot(), invalid = await f.request(get, manager);
      expect(invalid.headers.has(revisionHeader)).toBe(false);
      expect(await invalid.json()).toMatchObject({ status: 400, data: null });
      const current = await (await f.request(modern, manager)).json<{ data: { revision: string } }>();
      const attempt = headers(current.data.revision);
      expect(await submit(attempt)).toMatchObject({ http: 400, status: 400, data: {
        code: grant.toUpperCase() + '_REJECTED', operation: 'update', operationId: attempt[operationHeader],
        payloadHash: await themeHash(canonical(current.data.revision)),
      } });
      expect(await snapshot()).toEqual(corrupt);
    });

    it(key + ' refuses to expand a sparse imported template beyond its own read limit', async () => {
      const saved = JSON.stringify({ opaque: 'x'.repeat(1_048_576 - 13) });
      expect(saved.length).toBe(1_048_576);
      await f.db.insert(systemDise).values({ id: 77, templateName: template, type: 3, value: saved });
      const initial = await read(), control = headers(initial.revision);
      expect(await submit(control)).toMatchObject({ http: 400, status: 400, data: {
        code: grant.toUpperCase() + '_REJECTED', operation: 'update', operationId: control[operationHeader],
        payloadHash: await themeHash(canonical(initial.revision)),
      } });
      expect(await read()).toEqual(initial);
      expect((await snapshot()).logs).toEqual([]);
    });
  }
});
