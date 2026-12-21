import { expect, it } from 'vitest';
import { createContainerFromDb } from '@/lib/di';
import { systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, assertDelegablePermissions, normalizeRoleRules, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { financeMemoryPostgres } from './helpers/financePostgres';

const grants = [
  ['userAgent', 'distribution', 'promoter_directory.export'],
  ['storeProduct', 'product', 'product.export'],
  ['storeProductCardTemplate', 'product', 'product_card_template.view'],
  ['wechatUser', 'user', 'wechat_user.export'],
  ['storeMerchant', 'store', 'pickup_store.export'],
  ['expressList', 'express', 'express.export'],
  ['systemFormDataExport/:id', 'config', 'system_form.export'],
  ['storeOrder', 'order', 'order.export'],
  ['batchOrderDelivery/:id/:queueType/:cacheType', 'order', 'order_delivery.export'],
  ['divisionOrderExport', 'division', 'division.export'],
  ['storeSeckill', 'activity', 'seckill_export.view'],
  ['storeBargain', 'activity', 'bargain_export.view'],
  ['storeIntegralOrder', 'order', 'integral_order_export.view'],
  ['userRecharge', 'recharge_order', 'recharge_order.export'],
  ['userCommission', 'commission', 'commission.export'],
  ['invoiceExport', 'invoice', 'invoice.export'],
] as const;

it.each(grants)('limits %s to its explicit read action and disallows implicit delegation', (name, group, key) => {
  const path = '/adminapi/export/' + name;
  for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, path)).toBe(key);
  for (const verb of ['PUT', 'POST', 'PATCH', 'DELETE']) expect(requiredAdminPermission(verb, path)).toBeNull();
  for (const suffix of ['/1', '/', 's']) expect(requiredAdminPermission('GET', path + suffix)).not.toBe(key);
  expect(normalizeRoleRules(key)).toBe(key);
  const other = new Set<string>([group + '.view', group + '.manage', 'combination_export.view', 'bill.export',
    ...grants.map(row => row[2]).filter(permission => permission !== key)]);
  expect(() => assertDelegablePermissions(other, [key])).toThrow('不能授予超出当前管理员范围');
  expect(() => assertDelegablePermissions(new Set([key]), [key])).not.toThrow();
});

it('offers each action once and never turns old numeric rows into an export authority', async () => {
  const f = await financeMemoryPostgres([systemMenus, systemRole], { namespace: 'public' });
  try {
    const service = new AdminPermissionService(createContainerFromDb(f.db));
    const tree = service.permissionTree();
    const menus = grants.flatMap(([name, , key], i) => [
      { apiUrl: 'export/' + name, uniqueAuth: 'export-' + name },
      { apiUrl: '/adminapi/export/' + name, uniqueAuth: '' },
      { apiUrl: '/adminapi/export/' + name, uniqueAuth: key },
    ].map((menu, j) => ({ ...menu, id: 190006400 + 3 * i + j, type: 1, authType: 2, access: 1, methods: 'GET' })));
    await f.db.insert(systemMenus).values(menus);
    const ids = menus.map(menu => String(menu.id));
    expect(await service.resolveManyRulePermissionKeys(ids)).toEqual(ids.map(() => []));
    expect(await service.resolveRulePermissionKeys(ids.join(','))).toEqual([]);
    for (const [, group, key] of grants) {
      expect(tree.filter(parent => parent.children.some(child => child.key === key)).map(parent => parent.key)).toEqual([group]);
      expect(await service.resolveRulePermissionKeys(key)).toEqual([key]);
      expect(await service.resolveRulePermissionKeys(group + '.view,' + group + '.manage')).not.toContain(key);
    }
    const existing = await service.resolveRulePermissionKeys('activity.manage,order.manage,invoice.manage,recharge_order.view,commission.view');
    expect(grants.filter(([, , key]) => existing.includes(key))).toEqual([]);
  } finally { await f.close(); }
}, 30_000);
