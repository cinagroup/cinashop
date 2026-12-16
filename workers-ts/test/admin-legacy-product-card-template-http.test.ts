import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { AdminLegacyProductExportService } from '@/services/admin/AdminLegacyProductExportService';
import { normalizeVirtualCardImport } from '@/services/product/VirtualProductInventoryService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const path = '/adminapi/export/storeProductCardTemplate';
const grant = 'product_card_template.view', edit = 'product.manage', both = edit + ',' + grant;
const menus = edit + ',193980,193981', view = 'product.view,' + grant, other = edit + ',product.export';
const workbook = { Accept: 'application/vnd.ms-excel' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  // No product, inventory, ticket or order tables are present in this database.
  f = await adminLegacyHttp([], [both, grant, edit, view, menus, other]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 193980, authType: 2, apiUrl: path, methods: 'GET', uniqueAuth: grant },
    { id: 193981, authType: 2, apiUrl: path.slice(10), methods: 'GET', uniqueAuth: 'export-storeProductCardTemplate' },
  ]);
}, 30000);
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

it('fulfils the no-argument product.js wrapper and maps the blank columns to legacy editor rows', async () => {
  const api = readFileSync('test/fixtures/php-admin-source/src/api/product.js', 'utf8');
  expect(api).toMatch(/function exportProductCard\(data\) \{\s*return request\(\{\s*url: 'export\/storeProductCardTemplate',\s*method: 'get'\s*\}\);/);
  const response = await f.request(path, both);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('vary')).toContain('Accept');
  const result = await response.json() as { status: number; data: { filekey: string[] } };
  expect(result.status).toBe(200);
  expect(result.data).toEqual({ filename: expect.stringMatching(/^商品卡密模版_\d{14}$/u), header: ['卡号', '卡密'],
    filekey: ['card_no', 'card_pwd'], export: [] });
  const row = (number: string, password: string) => Object.fromEntries(result.data.filekey.map((key, i) => [key, [number, password][i]]));
  const sample = row('00001654449992222888', '0003');
  expect(normalizeVirtualCardImport([sample, row('', '0002'), sample])).toEqual({
    cards: [{ cardNo: '00001654449992222888', cardPwd: '0003' }, { cardNo: '', cardPwd: '0002' }], requestDuplicates: 1,
  });
  expect(() => normalizeVirtualCardImport([row('001', '')])).toThrow('密码不能为空');
  expect(normalizeVirtualCardImport(Array(1000).fill(row('', '1'.repeat(255)))).requestDuplicates).toBe(999);
  expect(() => normalizeVirtualCardImport([row('', '1'.repeat(256))])).toThrow('不能超过255');
  expect(() => normalizeVirtualCardImport(Array(1001).fill(sample))).toThrow('1000');
});

it('downloads a text-column Excel workbook with instructions separated from the input sheet', async () => {
  const response = await f.request(path, both, 'GET', undefined, workbook);
  expect(response.headers.get('content-disposition')).toBe('attachment; filename="virtual-card-import.xml"');
  expect(response.headers.get('content-type')).toMatch(/^application\/vnd.ms-excel/);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  const xml = await response.text();
  expect(xml).toMatch(/^<\?xml .*<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"/s);
  expect(xml).toContain('<Style ss:ID="Text"><NumberFormat ss:Format="@"/>');
  expect(xml).not.toMatch(/<!DOCTYPE|Formula|HRef|<Script/iu);
  const [input, instructions, end] = xml.split('</Worksheet>');
  expect(input.match(/<Column ss:StyleID="Text"/g)).toHaveLength(2);
  expect(input.match(/<Data ss:Type="String">[^<]+/g)).toEqual(['<Data ss:Type="String">卡号', '<Data ss:Type="String">卡密']);
  expect(instructions).toMatch(/卡号可留空，密码必填.*255.*1000/s);
  expect(end.trim()).toBe('</Workbook>');
  const head = await f.request(path, both, 'HEAD', undefined, workbook);
  expect(head.headers.get('content-disposition')).toBe(response.headers.get('content-disposition'));
  expect(await head.text()).toBe('');
});

it('denies numeric grants, adjacent exports and injected inventory, scope or ticket arguments before download', async () => {
  for (const role of [null, 'customer', grant, edit, view, menus, other]) {
    const res = await f.request(path, role, 'GET', undefined, workbook);
    expect(res.headers.has('content-disposition')).toBe(false);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toMatchObject({ data: null, status: role === null ? ApiErrorCode.ERR_LOGIN
      : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH });
  }
  for (const query of ['product_id=2', 'supplier_id=1', 'ticket=synthetic', 'page=1', 'id=1&id=2', 'x=%ff']) {
    const res = await f.request(path + '?' + query, both, 'GET', undefined, workbook);
    expect(res.headers.has('content-disposition')).toBe(false);
    expect(await res.json()).toMatchObject({ status: 400, data: null });
  }
  expect((await f.request('/api/admin/export/storeProductCardTemplate', both)).status).toBe(404);
});

it('rechecks both live grants after admission and refuses division-bound accounts', async () => {
  const proto = AdminLegacyProductExportService.prototype, original = proto.cardTemplate;
  const rules = (rules: string) => f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
  for (const remaining of [grant, edit]) {
    const spy = vi.spyOn(proto, 'cardTemplate').mockImplementationOnce(async function (this: AdminLegacyProductExportService, query) {
      await rules(remaining);
      return original.call(this, query);
    });
    try {
      expect(await (await f.request(path, both)).json()).toMatchObject({ data: null, status: ApiErrorCode.ERR_AUTH });
      expect(spy).toHaveBeenCalledOnce();
    } finally { spy.mockRestore(); await rules(both); }
  }
  const bind = (divisionId: number) => f.db.update(systemAdmin).set({ divisionId }).where(eq(systemAdmin.id, 8100));
  await bind(33);
  try {
    expect(await (await f.request(path, both)).json()).toMatchObject({ data: null, status: ApiErrorCode.ERR_AUTH });
  } finally { await bind(0); }
});
