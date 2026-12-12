import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { storeCombination, storePink, storeProduct, systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const path = '/adminapi/export/storeCombination', current = '/adminapi/activity/combinations/export';
const exporter = 'combination_export.view', other = 'combination.manage,combination_statistics.view,combination_group.view';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([storeCombination, storePink, storeProduct], [exporter, other, '9121']);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({ id: 9121, authType: 2, methods: 'GET', apiUrl: path });
  await f.db.insert(storeProduct).values({ id: 71, otPrice: '52.33' });
  await f.db.insert(storeCombination).values([
    { id: 81, productId: 71, storeName: '=1+2', price: '15.00', otPrice: '99.00', sort: 9 },
    { id: 82, productId: 72, storeName: '第二项', price: '16.00', sort: 1 },
    { id: 83, productId: 71, storeName: '旧记录', isDel: 1, sort: 10 },
  ]);
  await f.db.insert(storePink).values([{ combinationId: 81, kId: 0, status: 2 }, { combinationId: 81, kId: 1, status: 2 }]);
}, 30000);
afterAll(async () => {
  try {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); await f?.close(); }
}, 30000);

async function get(target: string, role: string | null = exporter) {
  const response = await f.request(target, role);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  return await response.json() as { status: number; data: { snapshot: string } };
}

it('requires the dedicated export rule, not catalog, statistics or numeric grants', async () => {
  expect(requiredAdminPermission('GET', path)).toBe(exporter);
  expect(requiredAdminPermission('POST', path)).toBeNull();
  for (const role of ['9121', other]) expect(await get(path, role)).toMatchObject({ status: 400011, data: null });
  for (const role of [null, 'customer']) expect((await get(path, role)).status).not.toBe(200);
  expect((await f.request('/api/admin/export/storeCombination', exporter)).status).toBe(404);
  const head = await f.request(path, exporter, 'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
});

it('preserves safe cells, base strike prices and excludes deleted or changed cohorts', async () => {
  const first = await get(path + '?limit=1');
  expect(first).toEqual(await get(current + '?limit=1'));
  expect(first).toMatchObject({ status: 200, data: { count: 2, has_more: true, export: [
    { id: '81', title: "'=1+2", ot_price: '52.33', price: '15.00', people: '1', count_people_all: '2', count_people_pink: '1' },
  ] } });
  const second = path + '?limit=1&page=2&snapshot=' + first.data.snapshot;
  expect(await get(second)).toMatchObject({ status: 200, data: { count: 2, has_more: false, export: [{ id: '82', ot_price: '' }] } });
  for (const search of ['?limit=1001', '?page=2', '?uid=1', '?status=1&status=0', '?keyword=%ff'])
    expect(await get(path + search)).toMatchObject({ status: 400, data: null });
  await f.db.update(storeCombination).set({ storeName: '已变化' }).where(eq(storeCombination.id, 82));
  expect(await get(second)).toMatchObject({ status: 400, data: null });
});
