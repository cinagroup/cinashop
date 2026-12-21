import { afterAll, beforeAll, expect, it } from 'vitest';
import { systemMenus, systemRole } from '@/models/schema';
import { SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import { financeMemoryPostgres } from './helpers/financePostgres';

let fixture: Awaited<ReturnType<typeof financeMemoryPostgres>>;
let permissions: SupplierPermissionService;
const principal = { id: 22, roles: '456', isPrimary: false };

beforeAll(async () => {
  fixture = await financeMemoryPostgres([systemRole, systemMenus], { namespace: 'public' });
  expect(fixture.isMemory).toBe(true);
  permissions = new SupplierPermissionService(fixture.db);
  await fixture.db.insert(systemMenus).values([
    { id: 761, type: 1, methods: 'GET', apiUrl: 'order/scan_list' },
    { id: 801, type: 1, methods: 'GET', apiUrl: 'order/offline_scan' },
    { id: 901, type: 4, methods: 'GET', apiUrl: 'order/scan_list' },
    { id: 902, type: 4, methods: 'GET|POST', apiUrl: ' /SupplierApi/Order/OFFLINE_SCAN/ ' },
    { id: 903, type: 4, methods: '', apiUrl: 'order/scan_list?scope=platform' },
    { id: 904, type: 4, methods: 'PUT,DELETE', apiUrl: '/order/offline_scan/:id' },
    { id: 905, type: 4, methods: 'GET', apiUrl: 'order/list' },
    { id: 906, type: 4, methods: 'POST', apiUrl: 'order/pay_offline/:id' },
  ].map(row => ({ ...row, access: 1, authType: 2 })));
  await fixture.db.insert(systemRole).values([
    { id: 456, rules: '761,801,901,902,903,904,supplier.product.view', relationId: 7, type: 4 },
    { id: 457, rules: '901,905', relationId: 7, type: 4 },
    { id: 458, rules: '902,906', relationId: 8, type: 4 },
  ]);
}, 30000);
afterAll(async () => { await fixture?.close(); });

it('never projects unsupported scan menus into order rights in role previews', async () => {
  expect(await permissions.resolveManyRulePermissionKeys([
    '761,801', '901', '902', '903', '904', '901,905', '902,supplier.order.view',
  ])).toEqual([[], [], [], [], [], ['supplier.order.view'], ['supplier.order.view']]);
});

it('rejects ordinary order reads and payment confirmations for imported scan menus', async () => {
  const grants = await permissions.permissionsFor(principal, 7);
  expect([...grants]).toEqual(['supplier.product.view']);
  expect(permissions.buildNavigation(grants).map(menu => menu.path)).not.toContain('/orders');
  for (const [method, path] of [['GET', 'list'], ['POST', 'pay_offline/1']]) {
    await expect(permissions.assertAuthorized(principal, 7, method, '/supplierapi/order/' + path))
      .rejects.toThrow('暂时没有权限访问');
  }
});

it('keeps independent numeric order grants and the tenant boundary intact', async () => {
  const staff = { ...principal, roles: '457,458' };
  expect(await permissions.permissionsFor(staff, 7)).toEqual(new Set(['supplier.order.view']));
  expect(await permissions.permissionsFor(staff, 8)).toEqual(new Set(['supplier.order.manage', 'supplier.order.view']));
  expect(await permissions.permissionsFor(staff, 9)).toEqual(new Set());
});
