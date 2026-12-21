import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { systemConfig } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { financeMemoryPostgres } from './helpers/financePostgres';

const path = '/adminapi/login/info';
const app = new Hono<AppHonoEnv>();
const env = { APP_KEY: 'synthetic-login-branding-key' } as Env;
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
beforeAll(async () => {
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No network'));
  f = await financeMemoryPostgres([systemConfig], { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  const container = createContainerFromDb(f.db);
  app.use('*',async (c,next) => { c.set('container',container); await next(); });
  app.onError(errorHandler);
  app.route('/adminapi',adminapiRoutes);
},30000);
beforeEach(async () => { await f.db.delete(systemConfig); });
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function call(query = '', headers: Record<string,string> = {}, bindings = env) {
  const res = await app.request('https://api.example' + path + query,{ headers },bindings);
  expect(res.headers.get('Cache-Control')).toContain('no-store');
  expect(res.headers.has('set-cookie')).toBe(false);
  const body = await res.json<{status:number; data: Record<string,unknown> | null}>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|APP_KEY|system_config|password|captcha|token|SELECT /iu);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}
const defaults = { site_name: '', login_logo: '', site_logo_square: '', ico_path: '', admin_login_slide: [] };
it('renders the anonymous login page with only display fields from the highest priority platform values', async () => {
  await f.db.insert(systemConfig).values([
    { menuName: 'site_name', value: 'PRIVATE', sort: 2 },
    { menuName: 'site_name', value: '"商店"', sort: 2 },
    { menuName: 'site_name', value: 'PRIVATE', sort: 1 },
    { menuName: 'site_name', value: 'PRIVATE', isStore: 1, sort: 9 },
    { menuName: 'site_url', value: 'https://shop.example/path' },
    { menuName: 'login_logo', value: '["/api/assets/23"]' },
    { menuName: 'site_logo_square', value: '/uploads/brand.png' },
    { menuName: 'ico_path', value: 'https://cdn.example/icon.ico' },
    { menuName: 'admin_login_slide', value: JSON.stringify(['/static/banner.jpg','/static/banner.jpg','/api/assets/24',
      '/static/3.jpg','/static/4.jpg','/static/5.jpg','/static/PRIVATE.jpg']) },
    ...['record_No','site_logo','wechat_share_title','admin_password','captcha','APP_KEY'].map(menuName => ({ menuName, value: 'PRIVATE' })),
  ]);
  const before = await f.db.select().from(systemConfig).orderBy(systemConfig.id);
  for (const headers of [{}, { Authorization: 'Bearer PRIVATE' }] as Record<string,string>[]) {
    const result = await call('',headers);
    expect(result.status).toBe(200);
    expect(result.data).toStrictEqual({
      site_name: '商店', login_logo: expect.stringMatching(/^https:\/\/api\.example\/api\/assets\/23\?expires=\d+&signature=[\w-]+$/),
      site_logo_square: 'https://shop.example/uploads/brand.png', ico_path: 'https://cdn.example/icon.ico',
      admin_login_slide: ['https://shop.example/static/banner.jpg',expect.stringMatching(/^https:\/\/api\.example\/api\/assets\/24\?expires=\d+&signature=[\w-]+$/),
        'https://shop.example/static/3.jpg','https://shop.example/static/4.jpg','https://shop.example/static/5.jpg'],
    });
  }
  const head = await app.request(path,{ method:'HEAD' },env);
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await f.db.select().from(systemConfig).orderBy(systemConfig.id)).toEqual(before);
});
it('drops unsafe media and malformed settings without exposing any other config or unsigned private asset', async () => {
  expect((await call()).data).toStrictEqual(defaults);
  await f.db.insert(systemConfig).values([
    { menuName: 'site_name',value: '<script>PRIVATE</script>' },
    { menuName: 'login_logo',value: '/api/assets/7?PRIVATE' },
    { menuName: 'site_logo_square',value: '["broken"' },
    { menuName: 'ico_path',value: 'https://PRIVATE:pw@host.test/favicon.ico' },
    { menuName: 'admin_login_slide',value: JSON.stringify(['javascript:PRIVATE','//PRIVATE/a.jpg','/static/%2e%2e/PRIVATE.jpg',
      'http://PRIVATE/a.jpg','/adminapi/PRIVATE.png','https://cdn.example/private.png?token=PRIVATE',{}]) },
  ]);
  expect((await call()).data).toStrictEqual(defaults);
  expect((await call('',{},{} as Env)).status).toBe(503);
});
it('refuses config selection, body hints and tenant overrides and exposes no login action', async () => {
  for (const query of ['?key=APP_KEY','?site_name=1','?id=1&id=2']) expect((await call(query)).status).toBe(400);
  for (const key of ['X-Store-Id','X-Tenant-Id','X-Admin-Id','X-Supplier-Id','X-Merchant-Id','Content-Length'])
    expect((await call('',{ [key]: '1' })).status).toBe(400);
  // The existing Admin wildcard returns an HTTP 200 envelope with business status 501.
  for (const method of ['POST','PUT','PATCH','DELETE']) {
    const response = await app.request(path,{ method },env);
    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({ status: 501, data: null, msg: `接口 ${path} 尚未迁移到 Workers` });
  }
});
