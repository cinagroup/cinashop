import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { systemAdmin, systemConfig, systemMenus, systemRole } from '@/models/schema';
import { getCopyright } from '@/controllers/api/v1/PublicController';
import { adminapiRoutes } from '@/routes/adminapi';
import { AdminPermissionService } from '@/services/admin/AdminPermissionService';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const { open, close } = vi.hoisted(() => ({ open: vi.fn(), close: vi.fn(async () => {}) }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const cache = new Map<string, string>();
const env = {
  APP_KEY: 'synthetic-admin-header-test', UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '',
  CONFIG_KV: { get: async (key: string) => cache.get(key) ?? null,
    put: async (key: string, value: string) => { cache.set(key, value); } },
} as unknown as Env;
const pwd = 'test-password-claim';
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.onError(errorHandler);

describe('current administrator navigation and brand assets', () => {
  let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No remote session or assets'));
    f = await financeMemoryPostgres([systemAdmin, systemConfig, systemMenus, systemRole], { namespace: 'public' });
    const container = createContainerFromDb(f.db);
    open.mockReturnValue({ container, close });
    app.use('*', async (c, next) => { c.set('container', container); await next(); });
    app.route('/adminapi', adminapiRoutes);
    app.get('/api/get_copyright', getCopyright);
    await f.db.insert(systemRole).values([{ id: 1, rules: 'recharge_order.view' }, { id: 2, rules: 'invoice.export' }, { id: 3, rules: 'config.view' }, { id: 4, rules: 'config.manage' }]);
    await f.db.insert(systemAdmin).values([
      { id: 1, account: 'reader', pwd, level: 1, roles: '1' },
      { id: 2, account: 'export', pwd, level: 1, roles: '2' },
      { id: 3, account: 'supplier', pwd, level: 0, adminType: 4 },
      { id: 4, account: 'scoped', pwd, level: 0, relationId: 11 },
      { id: 6, account: 'config-viewer', pwd, level: 1, roles: '3' },
      { id: 7, account: 'config-manager', pwd, level: 1, roles: '4' },
      { id: 5, account: 'disabled', pwd, level: 0, status: 0 },
    ]);
    await f.db.insert(systemConfig).values([
      { menuName: 'site_url', value: 'https://shop.example/path' },
      { menuName: 'site_logo', value: '["/uploads/brand.png"]' },
      { menuName: 'site_logo', value: '/private-store.png', isStore: 1 },
      { menuName: 'site_logo_square', value: '/api/assets/33' },
      { menuName: 'erp_open', value: '"1"' },
      { menuName: 'erp_account', value: 'synthetic-erp-data' },
      { menuName: 'copyright_context', value: '本站版权' },
      { menuName: 'copyright_image', value: '/uploads/legal.png' },
      { menuName: 'image_site_url', value: 'https://cdn.example' },
      { menuName: 'private_setting', value: 'private-setting-value' },
    ]);
  }, 30_000);
  afterAll(async () => {
    try { expect(fetch).not.toHaveBeenCalled(); expect(open.mock.calls.length).toBe(close.mock.calls.length); }
    finally { vi.restoreAllMocks(); await f?.close(); }
  });
  async function request(path: string, id = 1, auth = md5(pwd)) {
    const token = id && (await createToken(id, 'admin', auth, env.APP_KEY)).token;
    const response = await app.request('https://admin.example/adminapi/' + path, {
      headers: token ? { Authorization: 'Bearer ' + token } : {},
    }, env);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    return await response.json() as { status: number; data: unknown };
  }

  it.each(['menus', 'logo'])('rejects missing, wrong realm, changed or targeted reads of %s', async path => {
    for (const id of [0, 3, 4, 5]) expect((await request(path, id)).status).not.toBe(200);
    expect((await request(path, 1, md5('obsolete'))).status).not.toBe(200);
    for (const query of ['?id=2', '?roles=1', '?key=site_url']) expect((await request(path + query)).status).not.toBe(200);
    const permissions = new AdminPermissionService(createContainerFromDb(f.db));
    const reader = { id: 1, account: 'reader', realName: '', divisionId: 0, level: 1, roles: '1' };
    for (const verb of ['POST', 'DELETE']) await expect(permissions.assertAuthorized(reader, verb, '/adminapi/' + path)).rejects.toThrow();
    await expect(permissions.assertAuthorized(reader, 'GET', '/adminapi/' + path + '/1')).rejects.toThrow();
  });

  it('uses live login menu visibility and never substitutes the full permission tree', async () => {
    const permissions = new AdminPermissionService(createContainerFromDb(f.db));
    const first = await request('menus');
    expect(first.status).toBe(200);
    expect(first.data).toStrictEqual(permissions.buildMenus(new Set(['recharge_order.view'])));
    expect(first.data).toMatchObject([{ path: '/finance/recharges' }]);
    expect(await request('menus', 2)).toMatchObject({ status: 200, data: [] });
    await f.db.update(systemRole).set({ rules: 'commission.view' }).where(eq(systemRole.id, 1));
    expect((await request('menus')).data).toMatchObject([{ path: '/finance/commissions' }]);
  });

  it('reads only the ERP switch and public copyright fields with config view, never connection settings', async () => {
    for (const path of ['erp/config', 'copyright']) {
      for (const id of [0, 1, 2, 3, 4, 5]) expect((await request(path, id)).status).not.toBe(200);
      expect((await request(path + '?name=erp_account', 6)).status).not.toBe(200);
    }
    for (const id of [6, 7]) {
      const erp = await request('erp/config', id);
      expect(erp.status).toBe(200);
      expect(erp.data).toStrictEqual({ open_erp: true });
      expect((await request('copyright', id)).data).toStrictEqual({
        copyright_context: '本站版权', copyright_image: '/uploads/legal.png', image_site_url: 'https://cdn.example',
      });
    }
    expect(cache.has('cfg_erp_account')).toBe(false);
    cache.set('cfg_erp_open', 'enabled');
    expect((await request('erp/config', 6)).data).toStrictEqual({ open_erp: false });
  });

  it.each(['/adminapi/copyright','/api/get_copyright'])('projects only fresh display values at %s', async path => {
    const admin = path.startsWith('/adminapi/');
    const token = (await createToken(6, 'admin', md5(pwd), env.APP_KEY)).token;
    const headers = new Headers();
    if (admin) headers.set('Authorization', 'Bearer ' + token);
    const read = async () => (await app.request(path, { headers }, env)).json<{status:number; data:unknown}>();
    const keys = ['copyright_context','copyright_image','image_site_url'];
    for (const key of keys) cache.set('cfg_'+key,'STALE');
    const current = { copyright_context:'本站版权', copyright_image:'/uploads/legal.png', image_site_url:'https://cdn.example' };
    const original = await f.db.select().from(systemConfig).orderBy(systemConfig.id);
    try {
      expect(await read()).toMatchObject({status:200, data:current});
      for (const key of keys) cache.delete('cfg_'+key);
      await f.db.insert(systemConfig).values([
        {menuName:'copyright_context',value:'<b>PRIVATE</b>',sort:50},
        {menuName:'copyright_image',value:'/api/assets/8?token=PRIVATE',sort:50},
        {menuName:'image_site_url',value:'https://PRIVATE@cdn.example',sort:50},
        {menuName:'copyright_image',value:'/uploads/store.png',isStore:1,sort:99},
      ]);
      const before = await f.db.select().from(systemConfig).orderBy(systemConfig.id);
      expect((await read()).data).toStrictEqual({copyright_context:'',copyright_image:'',image_site_url:''});
      expect(await f.db.select().from(systemConfig).orderBy(systemConfig.id)).toEqual(before);
      for (const key of keys) expect(cache.has('cfg_'+key)).toBe(false);
      expect(await (await app.request(path,{method:'HEAD',headers},env)).text()).toBe('');
      if (admin) {
        headers.set('X-Store-Id','1');
        expect((await read()).status).toBe(400);
      }
    } finally {
      for (const key of keys) cache.delete('cfg_'+key);
      await f.db.delete(systemConfig).where(eq(systemConfig.sort,50));
      await f.db.delete(systemConfig).where(eq(systemConfig.sort,99));
    }
    expect(await f.db.select().from(systemConfig).orderBy(systemConfig.id)).toEqual(original);
  });

  it('limits the response to the platform logo pair, including signed private assets and safe fallback', async () => {
    const before = await f.db.select().from(systemConfig).orderBy(systemConfig.id);
    const value = await request('logo');
    expect(value.status).toBe(200);
    expect(value.data).toStrictEqual({ logo: 'https://shop.example/uploads/brand.png',
      logo_square: expect.stringMatching(/^https:\/\/admin\.example\/api\/assets\/33\?.*signature=/u) });
    expect(cache.has('cfg_private_setting')).toBe(false);
    cache.set('cfg_site_logo', 'javascript:alert(2)');
    cache.set('cfg_site_logo_square', 'https://user:pass@shop.example/asset.png');
    expect((await request('logo')).data).toEqual({ logo: '', logo_square: '' });
    expect(await f.db.select().from(systemConfig).orderBy(systemConfig.id)).toEqual(before);
  });
});
