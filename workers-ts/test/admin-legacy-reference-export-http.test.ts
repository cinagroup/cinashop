import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { expressCompany, systemForm, systemFormData, systemMenus, systemRole } from '@/models/schema';
import { AdminLegacyReferenceExportService } from '@/services/admin/AdminLegacyReferenceExportService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const express = '/adminapi/export/expressList', forms = '/adminapi/export/systemFormDataExport/';
const viewer = 'express.view,express.export', editor = 'express.manage,express.export';
const manager = 'config.manage,system_form.export', configReader = 'config.view,system_form.export';
const other = 'order.manage,express.manage,config.manage,combination_export.view', numeric = '1920601,1920602';
const title = '\u200b +预约"表"';
const template = [
  { id: 1, name: 'checkboxs', titleConfig: { value: '预约' }, wordsConfig: { list: [{ val: '上午' }, { val: '下午' }] } },
  { id: 2, name: 'texts', titleConfig: { value: '说明' } },
  { id: 3, name: 'uploadPicture', titleConfig: { value: '上传' } },
  { id: 4, name: 'dates', titleConfig: { value: '日期' } },
];
const answers = JSON.stringify([
  { id: 1, type: 'checkboxs', title: '预约', value: ['上午', '下午'] },
  { id: 2, type: 'texts', title: '说明', value: 'private-freeform' },
  { id: 3, type: 'uploadPicture', title: '上传', value: ['https://private-example.invalid'] },
  { id: 4, type: 'dates', title: '日期', value: '2026-11-30' },
  { id: 1, type: 'checkboxs', title: 'private-title', value: ['上午'] },
]);
const start = Date.parse('2026-08-31T16:03:31Z') / 1000;
type Result = { status: number; msg: string; data: { export: Record<string, string>[] } };

describe('private bounded Admin reference exports', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    companies: await f.db.select().from(expressCompany).orderBy(expressCompany.id),
    forms: await f.db.select().from(systemForm).orderBy(systemForm.id),
    answers: await f.db.select().from(systemFormData).orderBy(systemFormData.id),
  });
  let before: Awaited<ReturnType<typeof snapshot>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('External request forbidden'));
    // Deliberately omit users and provider configuration.
    f = await adminLegacyHttp([expressCompany, systemForm, systemFormData],
      [viewer, editor, manager, configReader, other, numeric, 'express.export', 'system_form.export']);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([
      { id: 1920601, authType: 2, apiUrl: express, methods: 'GET' },
      { id: 1920602, authType: 2, apiUrl: forms + '<id>', methods: 'GET' },
    ]);
    await f.db.insert(expressCompany).values([
      { id: 31, name: '=formula', code: ' @test', sort: 4, account: 'private-account', key: 'private-key' },
      { id: 32, name: '乙', code: 'B', sort: 4 }, { id: 33, name: '甲', code: 'A', sort: 6 },
      { id: 34, name: 'private-hidden', status: 0 }, { id: 35, name: 'private-hidden', isShow: 0 },
    ]);
    await f.db.insert(systemForm).values([
      { id: 7, name: title, status: 0, value: JSON.stringify(template) }, { id: 8, name: 'private-deleted', isDel: 1 },
      { id: 9, name: '批量' }, { id: 10, name: '界'.repeat(255) },
    ]);
    const line = { uid: 201, type: 1, relationId: 81, addTime: start, systemFormId: '7', value: answers };
    await f.db.insert(systemFormData).values([
      { ...line, id: 21 }, { ...line, id: 22, uid: 202, type: 2, relationId: 82, addTime: start + 1, value: 'broken' },
      { ...line, id: 23, systemFormId: '07' }, { ...line, id: 24, type: 3 }, { ...line, id: 25, isDel: 1 },
      { ...line, id: 26, systemFormId: '8' }, { ...line, id: 27, value: '[{"id":1,"id":2}]' },
    ]);
    before = await snapshot();
  }, 30_000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(async () => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function get(path: string, role: string | null) {
    const response = await f.request(path, role);
    expect(response.status, path).toBe(200);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    const data = await response.json() as Result;
    expect(JSON.stringify(data)).not.toMatch(/private-|partner_key|courier_name|account|avatar|uploadPicture/);
    return data;
  }

  it('requires both grants, retains numeric isolation and does not expose an alias', async () => {
    const permissions = new AdminPermissionService(f.session.container);
    expect(await permissions.resolveRulePermissionKeys(numeric)).toEqual([]);
    const entries = [[express, 'express.export', viewer], [forms + '7', 'system_form.export', manager]];
    for (const [path, grant] of entries) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(grant);
      expect(requiredAdminPermission('POST', path)).toBeNull();
      for (const denied of [null, 'customer', other, numeric, path === express ? manager : viewer])
        expect(await get(path, denied)).toMatchObject({ data: null, status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH });
    }
    expect(session).not.toHaveBeenCalled();
    for (const [path, grant, authorized] of entries) {
      expect(await get(path, grant)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
      expect((await f.request(path.replace('/adminapi/', '/api/admin/'), authorized)).status).toBe(404);
      const head = await f.request(path, authorized, 'HEAD');
      expect(head.headers.get('cache-control')).toBe('private, no-store');
      expect(await head.text()).toBe('');
    }
    expect(await get(forms + '7', configReader)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
  });

  it('exports only visible active carriers in sort and ID order, with formula protection and no partner fields', async () => {
    for (const role of [viewer, editor]) {
      const result = await get(express, role);
      expect(result.status).toBe(200);
      expect(result.data).toEqual({
        bounded: true, filename: expect.stringMatching(/^物流公司对照表_\d{14}$/u),
        header: ['物流公司名称', '物流公司编码'], filekey: ['name', 'code'],
        export: [{ name: '甲', code: 'A' }, { name: "'=formula", code: "' @test" }, { name: '乙', code: 'B' }],
      });
    }
  });

  it('renders the nine form columns from the redacted source, including damaged answers and closed ranges', async () => {
    const result = await get(forms + '7', manager);
    expect(result).toMatchObject({ status: 200, data: { bounded: true, filename: '系统表单-7-提交数据',
      header: ['记录ID','模板','用户','UID','手机号','来源类型','关联ID','表单内容','提交时间'],
      filekey: ['id','system_form_name','nickname','uid','phone','type','relation_id','value','add_time'],
      export: [{ id: '27', value: '已隐藏' }, { id: '22', value: '已隐藏' }, {
        id: '21', uid: '201', system_form_name: "'" + title, type: '1', relation_id: '81', nickname: '', phone: '',
        value: '预约：上午、下午；说明：已隐藏；表单项3：已隐藏；日期：2026-11-30；表单项5：已隐藏',
        add_time: '2026-09-01 00:03:31',
      }],
    } });
    const time = start + 1;
    expect(await get(forms + '7?type=2&uid=202&relation_id=82&start_time=' + time + '&end_time=' + time, manager))
      .toMatchObject({ status: 200, data: { export: [{ id: '22' }] } });
    expect(await get(forms + '7?type=1&uid=202', manager)).toMatchObject({ status: 200, data: { export: [] } });
  });

  it('rejects ambiguous input, hidden templates and any request to return only part of a file', async () => {
    for (const suffix of ['0', '07', '%37', '2147483648', '7?raw=1', '7?uid=1&%75id=2', '7?uid=%FF', '7?type=3',
      '7?uid=01', '7?start_time=2&end_time=1', '7?limit=100', '7?page=1'])
      expect(await get(forms + suffix, manager)).toMatchObject({ status: 400, data: null });
    for (const id of [8, 99]) expect(await get(forms + id, manager)).toMatchObject({ status: 404, data: null });
    for (const suffix of ['?page=1', '?limit=1000', '?status=0', '?supplier_id=9'])
      expect(await get(express + suffix, viewer)).toMatchObject({ status: 400, data: null });
    for (const [path, role] of [[forms + '7', manager], [express, viewer]]) {
      const response = await f.request(path, role, 'GET', undefined, { 'content-length': '1' });
      expect(await response.json()).toMatchObject({ status: 400, data: null });
    }
  });

  it('returns every internal batch together, rejecting invalid totals and oversized payloads', async () => {
    await f.exec("INSERT INTO system_form_data(id,system_form_id,value) SELECT 100+n,'9','[]' FROM generate_series(1,5001) n");
    try {
      expect(await get(forms + '9', manager)).toMatchObject({ status: 400, msg: expect.stringContaining('5000'), data: null });
      await f.exec("DELETE FROM system_form_data WHERE id=5101");
      const full = await get(forms + '9', manager);
      expect(full.data.export).toHaveLength(5000);
      expect(full.data.export[0].id).toBe('5100');
      expect(full.data.export[4999].id).toBe('101');
      await f.exec("UPDATE system_form_data SET system_form_id='10' WHERE id>100");
      expect(await get(forms + '10', manager)).toMatchObject({ status: 400, msg: expect.stringContaining('4MiB'), data: null });
      await f.exec("UPDATE system_form_data SET value=repeat('x',2097153),system_form_id='9' WHERE id=101");
      expect(await get(forms + '9', manager)).toMatchObject({ status: 400, data: null });
    } finally { await f.exec('DELETE FROM system_form_data WHERE id>100'); }
    await f.exec('INSERT INTO express_company(id) SELECT 100+n FROM generate_series(1,998) n');
    try {
      expect(await get(express, viewer)).toMatchObject({ status: 400, msg: expect.stringContaining('1000'), data: null });
      await f.exec('DELETE FROM express_company WHERE id=1098');
      expect((await get(express, viewer)).data.export).toHaveLength(1000);
    } finally { await f.exec('DELETE FROM express_company WHERE id>100'); }
  }, 30_000);

  it('rechecks authorization in the transaction and suppresses SQL failure details', async () => {
    const original = AdminLegacyReferenceExportService.prototype.formData;
    const changed = vi.spyOn(AdminLegacyReferenceExportService.prototype, 'formData').mockImplementationOnce(async function (
      this: AdminLegacyReferenceExportService, id: number, params: URLSearchParams,
    ) {
      await f.db.update(systemRole).set({ rules: 'config.manage' }).where(eq(systemRole.id, 8102));
      return original.call(this, id, params);
    });
    try { expect(await get(forms + '7', manager)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null }); }
    finally {
      changed.mockRestore();
      await f.db.update(systemRole).set({ rules: manager }).where(eq(systemRole.id, 8102));
    }
    await f.exec('ALTER TABLE express_company RENAME TO missing_company');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try { expect(await get(express, viewer)).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null }); }
    finally {
      quiet.mockRestore();
      await f.exec('ALTER TABLE missing_company RENAME TO express_company');
    }
  });
});
