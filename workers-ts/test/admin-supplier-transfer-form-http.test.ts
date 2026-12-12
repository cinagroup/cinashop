import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { supplierExtract, systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const route = '/adminapi/supplier/extract/transfer/', action = '/adminapi/supplier/extract/save_transfer/';
const manage = 'supplier_extract.manage', view = 'supplier_extract.view', numeric = '1900040500';
const other = 'supplier_bill.view,supplier_capital.manage,extract.manage,supplier_directory.manage';

describe('supplier voucher registration form', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external resources'));
    f = await adminLegacyHttp([supplierExtract], [manage, view, other, '1578', numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([
      { id: 1578, authType: 1, type: 1, menuPath: '/admin/supplier/cash/index', uniqueAuth: 'admin-supplier-cash-index' },
      { id: Number(numeric), authType: 2, apiUrl: route + '1', methods: 'GET' },
    ]);
    await f.db.insert(supplierExtract).values([
      { id: 1, supplierId: 1, extractPrice: '13.00', status: 1, payStatus: 0,
        bankCode: 'private-bank', voucherTitle: 'private-title', supplierMark: 'private-mark' },
      { id: 2, supplierId: 1, extractPrice: '7.00', status: 0, payStatus: 0 },
      { id: 3, supplierId: 1, extractPrice: '8.00', status: -1, payStatus: 0 },
      { id: 4, supplierId: 1, extractPrice: '9.00', status: 1, payStatus: 1 },
      { id: 5, supplierId: 1, extractPrice: '10.00', status: 1, payStatus: 0 },
    ]);
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  const state = () => f.db.select().from(supplierExtract).orderBy(supplierExtract.id);
  async function form(suffix: string, role: string | null = manage) {
    const response = await f.request(route + suffix, role);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    return response.json();
  }

  it('requires management, including HEAD, without making API and cash page menu IDs management grants', async () => {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, route + '1')).toBe(manage);
    expect(requiredAdminPermission('POST', route + '1')).toBeNull();
    for (const denied of [null, 'customer', other, view, numeric, '1578']) {
      expect(await form('1', denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
        : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
    }
    expect((await f.request('/api/admin/supplier/extract/transfer/1', manage)).status).toBe(404);
    expect(session).not.toHaveBeenCalled();
  });

  it('provides only form metadata for the eligible record and never exposes account details or alters a row', async () => {
    const before = await state();
    expect(await form('1')).toMatchObject({ status: 200, data: { title: '供应商转账登记',
      action: action + '1', method: 'POST', rules: [
        { field: 'voucher_title', required: true, maxlength: 30 },
        { field: 'voucher_image', required: false, maxlength: 256 },
      ] } });
    expect(JSON.stringify(await form('1'))).not.toMatch(/private-|bank|extract_price/);
    expect(await (await f.request(route + '1', manage, 'HEAD')).text()).toBe('');
    for (const suffix of ['0', '-1', '01', '%31', '2147483648', '1?status=1', '1?amount=2', '2', '3', '4']) {
      expect(await form(suffix)).toMatchObject({ status: 400, data: null });
    }
    expect(await form('99')).toMatchObject({ status: 404, data: null });
    expect(await state()).toEqual(before);
  });

  it('submits to the existing local registration endpoint and rechecks eligibility after a concurrent submission', async () => {
    const response = await f.request(route + '5', manage);
    const { data } = await response.json<{ data: { action: string; method: string } }>();
    expect(data.action).toBe(action + '5');
    const submit = async (body: object) => (await f.request(data.action, manage, data.method, JSON.stringify(body))).json();
    const before = await state();
    for (const body of [{}, { voucher_title: '登记', amount: 1 }, { voucher_title: 'a'.repeat(31) },
      { voucher_title: '登记', voucher_image: 'x'.repeat(257) }, { voucher_title: 'a\nb' }]) {
      expect(await submit(body)).toMatchObject({ status: 400, data: null });
    }
    expect(await state()).toEqual(before);
    expect(await submit({ voucher_title: '本机合成登记' })).toMatchObject({ status: 200 });
    expect(await form('5')).toMatchObject({ status: 400, data: null });
    expect(await submit({ voucher_title: '过期弹窗' })).toMatchObject({ status: 400, data: null });
    const after = await state();
    expect(after.slice(0, 4)).toEqual(before.slice(0, 4));
    expect(after[4]).toMatchObject({ id: 5, status: 1, payStatus: 1, voucherTitle: '本机合成登记',
      voucherImage: '', extractPrice: '10.00', adminId: 8100 });
  });
});
