import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemConfig, systemMenus } from '@/models/schema';
import { WechatMiniProgramCodeService } from '@/services/wechat/WechatMiniProgramCodeService';
import { createQrSvgDataUrl } from '@/services/user/MembershipScanService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const path = '/adminapi/user/member_scan', view = 'paid_membership.view', manage = 'paid_membership.manage';
const numeric = '15673', other = 'user.manage,config.manage';
const target = 'https://site.invalid/store/pages/annex/vip_active/index';
const synthetic = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
const provider = vi.spyOn(WechatMiniProgramCodeService.prototype, 'createMembershipActivationDataUrl');
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([systemConfig], [view, manage, other, numeric]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({ id: 15673, apiUrl: path, methods: 'GET', authType: 2 });
}, 30000);
beforeEach(async () => {
  provider.mockReset().mockResolvedValue(null);
  await f.exec('TRUNCATE system_config RESTART IDENTITY');
  await f.db.insert(systemConfig).values([
    { menuName: 'site_url', value: 'https://loser.invalid', sort: 1 },
    { menuName: 'site_url', value: JSON.stringify('https://site.invalid/store/'), sort: 1 },
    { menuName: 'site_url', value: 'https://store.invalid', isStore: 1, sort: 99 },
    { menuName: 'not_site_url', value: 'HIDDEN', sort: 100 },
  ]);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function read(role: string | null = view, query = '') {
  const response = await f.request(path + query, role);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  const raw = await response.text();
  expect(raw).not.toMatch(/loser\.invalid|store\.invalid|HIDDEN|provider-internal/);
  return JSON.parse(raw);
}
it('generates a fixed H5 activation QR locally and distinguishes disabled and ready mini programs', async () => {
  const before = await f.db.select().from(systemConfig);
  const h5 = { wechat_url: target, wechat_img: createQrSvgDataUrl(target) };
  expect((await read()).data).toEqual({ ...h5, routine_status: 'not_configured', routine: '' });
  provider.mockResolvedValueOnce(synthetic);
  expect((await read(manage)).data).toEqual({ ...h5, routine_status: 'ready', routine: synthetic });
  expect(provider.mock.calls).toEqual([[], []]);
  expect(await f.db.select().from(systemConfig)).toEqual(before);
});
it('keeps H5 available without leaking provider errors or accepting a forged image', async () => {
  provider.mockRejectedValueOnce(Error('provider-internal')).mockResolvedValueOnce('data:image/png;base64,QUJD');
  for (let i = 0; i < 2; i++) expect(await read()).toMatchObject({ status: 200,
    data: { wechat_url: target, routine_status: 'unavailable', routine: '' } });
});
it('rejects unrelated grants, arbitrary parameters and alternate credential sources before provider lookup', async () => {
  for (const role of [other, numeric]) expect(await read(role)).toMatchObject({ status: 400011, data: null });
  for (const role of [null, 'customer']) expect((await read(role)).status).not.toBe(200);
  for (const query of ['?uid=1', '?card_id=1', '?page=1', '?site_url=https://x.invalid', '?code=1&code=1'])
    expect(await read(view, query)).toMatchObject({ status: 400, data: null });
  const head = await f.request(path, view, 'HEAD');
  expect(head.status).toBe(200); expect(await head.text()).toBe('');
  expect(provider).not.toHaveBeenCalled();
});
it('never uses a store override or a stale fallback when the winning global URL is missing or unsafe', async () => {
  await f.exec('DELETE FROM system_config WHERE is_store=0');
  expect(await read()).toMatchObject({ status: 400, data: null });
  for (const value of ['ftp://site.invalid', 'https://x:y@site.invalid', 'https://site.invalid/?secret=1',
    'https://site.invalid/#secret', 'https://site.invalid/' + 'x'.repeat(2048), 'https://site.invalid/' + 'x'.repeat(4100)]) {
    await f.db.insert(systemConfig).values({ menuName: 'site_url', value, sort: 20 });
    expect(await read()).toMatchObject({ status: 400, data: null });
  }
  expect(provider).not.toHaveBeenCalled();
});
