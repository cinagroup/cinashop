import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { COUPON_PRODUCT_SCOPE_FENCE_SQL } from '@/migrations/couponProductScopeFence';
import { legacyCategory, storeBrand, storeCouponIssue, storeCouponProduct, storeCouponTemplate, storeCouponTemplateIssue,
  systemAdmin, systemMenus, systemRole, storeProductCategory } from '@/models/schema';
import { AdminCouponTemplateService } from '@/services/admin/AdminCouponTemplateService';
import * as forms from '@/services/admin/AdminLegacyMarketingFormService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { couponTemplateSnapshot, couponTemplateTables, seedCouponTemplates } from './helpers/couponTemplateFixture';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const category = 'integral_category.manage', issue = 'coupon.manage', publish = 'coupon_template_issue.manage';
const paired = 'coupon_template.view,' + publish, template = 'coupon_template.manage';
const reader = 'integral_category.view,coupon.view,coupon_template.view', unrelated = 'activity.manage,coupon_record.view,category.manage';
const root = '/adminapi/marketing/', create = root + 'integral/category/create', publication = root + 'coupon/issue/';
const status = (id: string | number) => root + 'coupon/released/' + id + '/status';
const newTemplate = root + 'coupon/create/';
const routes = [[create, category, category], [publication + '45001', paired, publish], [status(46002), issue, issue]] as const;
const menus = [...routes, ...['0', '1', '2'].map(type => [newTemplate + type])].map(([apiUrl], index) => ({ apiUrl, id: 198721 + index, authType: 2, methods: 'GET' }));
const numeric = menus.map(menu => menu.id).join(',');
const roles = [category, issue, publish, paired, template, reader, unrelated, numeric];
type Form = { action: string; method: string; rules: { field: string; type: string; value: unknown; source?: { action: string } }[] };
type Command = { id: number; issue_id: number; template_id: number };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No external I/O'));
  f = await adminLegacyHttp([...couponTemplateTables, storeBrand, legacyCategory], roles);
  session.mockReturnValue(f.session);
  await f.exec(COUPON_PRODUCT_SCOPE_FENCE_SQL);
  await seedCouponTemplates(f.db);
  await f.db.insert(systemMenus).values(menus);
  await f.db.insert(legacyCategory).values([
    { id: 100, group: 5, integralMin: 0, integralMax: 10, name: '低档' },
    { id: 101, group: 1, integralMin: 0, integralMax: 50, name: '其他域' },
  ]);
  const base = { couponType: 0, couponTitle: '合成发行', title: '合成发行', couponPrice: '5.00', useMinPrice: '10.00',
    receiveType: 1, day: 7, totalCount: 3, remainCount: 3, status: 1, rule: 'private-rule-marker' };
  const startTime = new Date('2001-01-01T00:00:00Z'), endTime = new Date('2001-02-01T00:00:00Z');
  await f.db.insert(storeCouponIssue).values([
    { ...base, id: 46002 }, { ...base, id: 46003, status: -1 }, { ...base, id: 46004, isDel: 1 },
    { ...base, id: 46005, startTime, endTime, status: 0 }, { ...base, id: 46006, startTime, endTime },
    { ...base, id: 46007, day: 0, useStartTime: startTime, useEndTime: endTime, status: 0 },
    { ...base, id: 46008, couponPrice: '0.00', status: 0 },
  ]);
}, 30000);
beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); }, 30000);

async function snapshot() {
  return { ...await couponTemplateSnapshot(f.db), categories: await f.db.select().from(legacyCategory).orderBy(legacyCategory.id) };
}
async function call<T = Form>(path: string, role: string | null, method = 'GET', body?: unknown) {
  const response = await f.request(path, role, method, JSON.stringify(body));
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  return await response.json() as { status: number; msg: string; data: T };
}
async function form(path: string, role: string) {
  const reply = await call(path, role);
  expect(reply.status, path + ' ' + reply.msg).toBe(200);
  const fields = reply.data.rules.map(rule => rule.field);
  expect(new Set(fields).size).toBe(fields.length);
  expect(reply.data.rules).toContainEqual({ type: 'hidden', field: 'request_id', value: expect.stringMatching(/^[0-9a-f-]{36}$/u) });
  return reply.data;
}
const values = (data: Form) => Object.fromEntries(data.rules.map(rule => [rule.field, rule.value]));
const submit = (data: Form, role: string, changes: Record<string, unknown> = {}) =>
  call<Command>('/adminapi/' + data.action, role, data.method, { ...values(data), ...changes });

it.each(routes)('binds %s to its own admin privilege and strictly read-only responses', async (path, role, key) => {
  const before = await snapshot();
  for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, path)).toBe(key);
  for (const denied of [null, 'customer', numeric, reader, unrelated, template, ...[category, issue, paired].filter(value => value !== role)]) {
    const code = denied === null ? ApiErrorCode.ERR_LOGIN : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect(await call(path, denied)).toMatchObject({ status: code, data: null });
  }
  expect(session).not.toHaveBeenCalled();
  for (const query of ['?id=1', '?admin_id=1', '?status=0&status=1', '?x=%ff'])
    expect(await call(path + query, role)).toMatchObject({ status: 400, data: null });
  const framed = await f.request(path, role, 'GET', undefined, { 'content-length': '1' });
  expect(await framed.json()).toMatchObject({ status: 400, data: null });
  expect((await f.request(path.replace('/adminapi/', '/api/admin/'), role)).status).toBe(404);
  const head = await f.request(path, role, 'HEAD');
  expect(head.headers.get('Cache-Control')).toBe('private, no-store');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  const first = await form(path, role), second = await form(path, role);
  expect(values(first).request_id).not.toEqual(values(second).request_id);
  expect(JSON.stringify(first)).not.toMatch(/private-rule-marker|coupon-template-synthetic-user|copy_input|admin_id|source_revision/u);
  expect(await snapshot()).toEqual(before);
});

it('requires the live template view and publication grants before reading any template', async () => {
  const before = await snapshot(), target = publication + '45001', id = 8100 + roles.indexOf(paired);
  const detail = vi.spyOn(AdminCouponTemplateService.prototype, 'detailInSnapshot');
  const original = forms.marketingForm, entry = vi.spyOn(forms, 'marketingForm');
  try {
    expect(await call(target, publish)).toMatchObject({ status: 400011, data: null });
    for (const rules of [publish, 'coupon_template.view']) {
      entry.mockImplementationOnce(async (...args) => {
        await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, id));
        return original(...args);
      });
      expect(await call(target, paired)).toMatchObject({ status: 400011, data: null });
      await f.db.update(systemRole).set({ rules: paired }).where(eq(systemRole.id, id));
    }
    expect(detail).not.toHaveBeenCalled();
  } finally {
    await f.db.update(systemRole).set({ rules: paired }).where(eq(systemRole.id, id));
    entry.mockRestore(); detail.mockRestore();
  }
  expect(await snapshot()).toEqual(before);
});

it('projects the template identity, eligibility and revision together in a read-only snapshot', async () => {
  const original = AdminCouponTemplateService.prototype.detailInSnapshot;
  const detail = vi.spyOn(AdminCouponTemplateService.prototype, 'detailInSnapshot').mockImplementationOnce(async function (this: AdminCouponTemplateService, tx, id) {
    const [settings] = await tx.execute(sql`SELECT current_setting('transaction_read_only') AS mode, current_setting('transaction_isolation') AS isolation`);
    expect(settings).toMatchObject({ mode: 'on', isolation: 'repeatable read' });
    return original.call(this, tx, id);
  });
  try {
    expect(await form(publication + '45002', paired)).toMatchObject({ template: { id: 45002, scope_type: 1, category_id: 4001 } });
    expect(detail).toHaveBeenCalledTimes(1);
  } finally { detail.mockRestore(); }
});

it('rejects noncanonical IDs, missing, deleted, expired or invalid targets without emitting a writable form', async () => {
  const before = await snapshot();
  for (const id of ['0', '01', '%31', '2147483648', '9999999999999']) {
    expect(await call(publication + id, paired)).toMatchObject({ status: 400, data: null });
    expect(await call(status(id), issue)).toMatchObject({ status: 400, data: null });
  }
  for (const [id, code] of [[45003, 400], [45004, 404], [45005, 400], [99999, 404]])
    expect(await call(publication + id, paired)).toMatchObject({ status: code, data: null });
  for (const [id, code] of [[46003, 400], [46004, 404], [46005, 400], [46007, 400], [46008, 400], [99999, 404]])
    expect(await call(status(id), issue)).toMatchObject({ status: code, data: null });
  expect(await snapshot()).toEqual(before);
});

it('submits the category rules into group 5 only and preserves the receipt on replay or conflicts', async () => {
  const data = await form(create, category);
  expect(data).toMatchObject({ method: 'POST', action: 'marketing/integral/category' });
  expect(values(data)).toEqual({ name: '', integral_min: 0, integral_max: 0, is_show: 1, sort: 0, request_id: expect.any(String) });
  const valid = { name: '中档', integral_min: 11, integral_max: 20 };
  const before = await snapshot();
  for (const changes of [{}, { ...valid, group: 1 }, { ...valid, integral_min: 10 }, { ...valid, request_id: '' }])
    expect((await submit(data, category, changes)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
  const result = await submit(data, category, valid);
  expect(result.status, result.msg).toBe(200);
  expect(await f.db.select().from(legacyCategory).where(eq(legacyCategory.id, result.data.id)))
    .toMatchObject([{ group: 5, name: '中档', integralMin: 11, integralMax: 20, isShow: 1 }]);
  const after = await snapshot();
  expect(await submit(data, category, valid)).toEqual(result);
  expect((await submit(data, category, { ...valid, name: '冲突' })).status).toBe(400);
  expect(await snapshot()).toEqual(after);
});

it('publishes the real source, then closes the resulting issue only with the current version of its status form', async () => {
  const data = await form(publication + '45001', paired);
  expect(data).toMatchObject({ method: 'POST', action: 'marketing/coupon/issue/45001',
    template: { id: 45001, title: '模板%_', scope_type: 2, product_ids: [4100, 4101], coupon_price: '5.00', valid_days: 7 } });
  expect(values(data)).toEqual({ receive_type: 1, is_permanent: 0, count: 1, start_time: '', end_time: '', full_reduction: '0.00',
    status: 1, revision: expect.stringMatching(/^[a-f0-9]{64}$/u), request_id: expect.any(String) });
  const before = await snapshot();
  expect((await submit(data, publish)).status).toBe(400011);
  for (const changes of [{ template_id: 45002 }, { coupon_price: '0.01' }, { count: 0 }, { is_permanent: 1 },
    { start_time: '2035-01-01T00:00:00Z' }, { full_reduction: '1' }, { revision: '' }])
    expect((await submit(data, paired, changes)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
  const created = await submit(data, paired);
  expect(created.status, created.msg).toBe(200);
  expect(created.data).toMatchObject({ template_id: 45001, issue_id: expect.any(Number) });
  const id = created.data.issue_id;
  expect(await f.db.select().from(storeCouponTemplateIssue)).toMatchObject([{ issueId: id, templateId: 45001, sourceRevision: values(data).revision }]);
  expect(await f.db.select().from(storeCouponProduct).orderBy(storeCouponProduct.productId))
    .toEqual([{ couponId: id, productId: 4100 }, { couponId: id, productId: 4101 }]);
  const published = await snapshot();
  expect(await submit(data, paired)).toEqual(created);
  const edit = await form(status(id), issue), stale = await form(status(id), issue);
  expect(edit).toMatchObject({ action: 'marketing/coupon/released/status/' + id, method: 'PUT', issue: { id, title: '模板%_' } });
  expect(values(edit)).toEqual({ status: 1, revision: expect.stringMatching(/^[a-f0-9]{64}$/u), request_id: expect.any(String) });
  for (const changes of [{ status: -1 }, { status: 0, revision: '' }, { status: 0, id: 46002 }, { status: 0, coupon_price: '0' }])
    expect((await submit(edit, issue, changes)).status).toBe(400);
  expect(await snapshot()).toEqual(published);
  const closed = await submit(edit, issue, { status: 0 });
  expect(closed).toMatchObject({ status: 200, data: { id } });
  expect(await f.db.select().from(storeCouponIssue).where(eq(storeCouponIssue.id, id)))
    .toMatchObject([{ status: 0, couponPrice: '5.00', totalCount: 1, remainCount: 1, isDel: 0 }]);
  const after = await snapshot();
  expect(await submit(edit, issue, { status: 0 })).toEqual(closed);
  expect((await submit(stale, issue)).status).toBe(400);
  expect(await snapshot()).toEqual(after);
});

it('allows expired active issues to close only, and rejects a stale publication after the template changes', async () => {
  const edit = await form(status(46006), issue);
  expect(edit.rules[0]).toMatchObject({ field: 'status', options: [{ value: 1, disabled: true }, { value: 0, disabled: false }] });
  expect((await submit(edit, issue)).status).toBe(400);
  expect((await submit(edit, issue, { status: 0 })).status).toBe(200);
  expect((await call(status(46006), issue)).status).toBe(400);
  const old = await form(publication + '45002', paired);
  await f.db.update(storeCouponTemplate).set({ sort: 12 }).where(eq(storeCouponTemplate.id, 45002));
  const before = await snapshot();
  expect((await submit(old, paired)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('matches the verified legacy creation wrapper and its exact three scope labels', async () => {
  const fixture = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit/bargain-records-source-binding-20261027.json'), 'utf8'));
  const source: string = fixture.PHP_sources.find((row: { file: string }) => row.file === 'view/admin/src/api/marketing.js').raw_utf8;
  expect(createHash('sha256').update(source).digest('hex')).toBe('bef418a916c1b5df20399b882593755dd7da13d630a98d888c09cb7853728f73');
  const block = source.slice(source.indexOf('type:添加优惠券类型'), source.indexOf('export function couponCreateApi') + 160);
  const labels = [...block.matchAll(/([012])：(通用|品类|商品)/gu)].map(match => [match[1], match[2]]);
  expect(labels).toEqual([['0', '通用'], ['1', '品类'], ['2', '商品']]);
  const wrapper = /function couponCreateApi\(type\)\s*\{\s*return request\(\{\s*url: `([^`]+)`,\s*method: 'get'\s*\}\)/u.exec(block);
  expect(wrapper?.[1]).toBe('marketing/coupon/create/${type}');
  for (const [type, label] of labels) {
    const editor = await form('/adminapi/' + wrapper![1].replace('${type}', type), template);
    expect(editor).toMatchObject({ title: '新增' + label + '优惠券模板', method: 'POST', action: 'marketing/coupon/save' });
    expect(values(editor).scope_type).toBe(Number(type));
  }
});

it('keeps all three template creation scopes distinct from issuance, record and numeric menu permissions', async () => {
  const before = await snapshot();
  for (const type of ['0', '1', '2']) {
    const path = newTemplate + type;
    for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, path)).toBe(template);
    for (const verb of ['POST', 'PUT', 'DELETE']) expect(requiredAdminPermission(verb, path)).toBeNull();
    for (const role of [null, 'customer', reader, unrelated, category, issue, paired, numeric]) {
      const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect(await call(path, role)).toMatchObject({ status, data: null });
    }
    const head = await f.request(path, template, 'HEAD');
    expect(head.headers.get('cache-control')).toContain('private, no-store');
    expect(await head.text()).toBe('');
    expect((await f.request('/api/admin/marketing/coupon/create/' + type, template)).status).toBe(404);
    expect((await call(path + '?category_id=4001', template)).status).toBe(400);
    const body = await f.request(path, template, 'GET', undefined, { 'content-length': '1' });
    expect(await body.json()).toMatchObject({ status: 400, data: null });
  }
  for (const bad of ['00', '01', '-1', '%30', '%31', '3', '0.0', '2147483648']) {
    expect(await call(newTemplate + bad, template)).toMatchObject({ status: 400, data: null });
  }
  expect(await snapshot()).toEqual(before);
});

it('verifies platform authority before showing options, including when grants change between admission and snapshot', async () => {
  const id = 8100 + roles.indexOf(template);
  const handler = forms.marketingForm;
  const gate = vi.spyOn(forms, 'marketingForm');
  try {
    await f.db.update(systemAdmin).set({ divisionId: 14 }).where(eq(systemAdmin.id, id));
    expect(await call(newTemplate + '1', template)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, id));
    gate.mockImplementationOnce(async (...args) => {
      await f.db.update(systemRole).set({ rules: reader }).where(eq(systemRole.id, id));
      return handler(...args);
    });
    expect(await call(newTemplate + '1', template)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    expect(gate).toHaveBeenCalledTimes(2);
  } finally {
    gate.mockRestore();
    await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, id));
    await f.db.update(systemRole).set({ rules: template }).where(eq(systemRole.id, id));
  }
});

it('submits the three editor payloads through the existing template writer without issuing coupons', async () => {
  const issues = await f.db.select().from(storeCouponIssue).orderBy(storeCouponIssue.id);
  for (const type of [0, 1, 2]) {
    const path = newTemplate + type;
    const before = await snapshot();
    const editor = await form(path, template);
    expect(editor).toMatchObject({ action: 'marketing/coupon/save', method: 'POST' });
    expect(values(editor)).toEqual({ request_id: expect.any(String), title: '', scope_type: type,
      category_id: 0, product_ids: [], coupon_price: '', use_min_price: '0.00', valid_days: 1, sort: 0, status: 1 });
    expect(values(await form(path, template)).request_id).not.toEqual(values(editor).request_id);
    const categoryRule = editor.rules.find(rule => rule.field === 'category_id');
    const productRule = editor.rules.find(rule => rule.field === 'product_ids');
    expect(categoryRule?.type).toBe(type === 1 ? 'select' : 'hidden');
    expect(productRule?.type).toBe(type === 2 ? 'select' : 'hidden');
    const changes = { title: '模板' + type, coupon_price: '3.5', category_id: 0, product_ids: [] as number[] };
    if (type === 1) {
      expect(categoryRule).toMatchObject({ options: [{ value: 4001, label: '真实商品分类', pid: 0 }] });
      changes.category_id = 4001;
    }
    if (type === 2) {
      expect(productRule).toMatchObject({ props: { multipleLimit: 100 },
        source: { action: 'marketing/coupon-templates/products', value: 'id', label: 'store_name' } });
      const source = productRule!.source!;
      const candidates = await call<{ list: { id: number }[] }>('/adminapi/' + source.action + '?page=1&limit=15', template);
      expect(candidates.status).toBe(200);
      changes.product_ids = candidates.data.list.map(row => row.id);
      expect(changes.product_ids).toEqual([4101, 4100]);
    }
    expect(await snapshot()).toEqual(before);
    const invalid = type === 0 ? [{ category_id: 4001 }, { product_ids: [4100] }] :
      type === 1 ? [{ category_id: 4002 }, { category_id: 0 }] :
      [{ product_ids: [4102] }, { product_ids: [] }, { product_ids: [{ id: 4100 }] }, { product_ids: [4100, 4100] }];
    for (const bad of [...invalid, { coupon_price: '0' }, { valid_days: 3651 }, { request_id: '' }])
      expect((await submit(editor, template, { ...changes, ...bad })).status).toBe(400);
    expect((await submit(editor, issue, changes)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(await snapshot()).toEqual(before);
    const saved = await submit(editor, template, changes);
    expect(saved.status, saved.msg).toBe(200);
    const [stored] = await f.db.select().from(storeCouponTemplate).where(eq(storeCouponTemplate.id, saved.data.id));
    expect(stored).toMatchObject({ title: changes.title, scopeType: type, categoryId: changes.category_id,
      productIds: type === 2 ? '4100,4101' : '', couponPrice: '3.50', useMinPrice: '0.00', validDays: 1, status: 1 });
    const after = await snapshot();
    expect(await submit(editor, template, changes)).toEqual(saved);
    expect((await submit(editor, template, { ...changes, sort: 1 })).status).toBe(400);
    expect(await snapshot()).toEqual(after);
  }
  expect(await f.db.select().from(storeCouponIssue).orderBy(storeCouponIssue.id)).toEqual(issues);
}, 20000);

it('checks visible ancestors and rejects an option hidden between opening and submission', async () => {
  await f.db.insert(storeProductCategory).values([
    { id: 4200, pid: 4002, cateName: '隐藏父类下的可见项' },
    { id: 4201, cateName: '供应商分类', relationId: 17, type: 2 },
  ]);
  try {
    const editor = await form(newTemplate + '1', template);
    expect(JSON.stringify(editor)).not.toMatch(/隐藏|供应商分类/);
    await f.db.update(storeProductCategory).set({ isShow: 0 }).where(eq(storeProductCategory.id, 4001));
    const before = await snapshot();
    expect((await submit(editor, template, { title: '失效候选', coupon_price: '2', category_id: 4001 })).status).toBe(400);
    expect(await snapshot()).toEqual(before);
  } finally {
    await f.db.update(storeProductCategory).set({ isShow: 1 }).where(eq(storeProductCategory.id, 4001));
    for (const id of [4200, 4201]) await f.db.delete(storeProductCategory).where(eq(storeProductCategory.id, id));
  }
});
