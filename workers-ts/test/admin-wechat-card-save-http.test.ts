import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemLog, systemRole, wechatCard } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/app/wechat/card', grant = 'wechat_member_card.manage', view = 'wechat_member_card.view';
const another = grant + ',user.view', origin = 'https://shop.example.com', appId = 'wx1234567890abcdef';
const cardId = 'ZX_PRIVATE_0421', form = { brand_name: '商店', title: '会员卡', logo_url: '/uploads/logo.png',
  service_phone: '400-888-0000', center_title: '会员中心', center_sub_title: '查看', center_url: origin + '/member',
  custom_cell: [{ name: '权益', tips: '详情', url: origin + '/benefits' }] };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>, key: string, reply: (path: string) => Promise<Response>;
let sent: Array<{ path: string; body: Record<string,unknown> }>;
const provider = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  if (url.origin === origin && url.pathname.startsWith('/uploads/') && init?.redirect === 'manual') {
    const bytes = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lB0AAAAASUVORK5CYII=','base64'));
    return new Response(bytes, { headers: { 'content-type': 'image/png' } });
  }
  if (url.origin !== 'https://api.weixin.qq.com') throw Error();
  if (url.pathname === '/cgi-bin/token') return Response.json({ access_token: 'test-token', expires_in: 7200 });
  if (url.searchParams.get('access_token') !== 'test-token' || init?.method !== 'POST' || init.redirect !== 'manual') throw Error();
  if (url.pathname === '/cgi-bin/material/add_material' && url.searchParams.get('type') === 'image' &&
      init.body instanceof FormData && init.body.get('media') instanceof Blob) return Response.json({ media_id: 'private-image' });
  sent.push({ path: url.pathname, body: JSON.parse(String(init.body)) });
  return reply(url.pathname);
});

function pin(value: string) { Object.assign(f.env, { WECHAT_LEGACY_CARD_AUTHORITY: value }); }
async function call(data: unknown = form, role: string | null = grant, headers = {}, query = '') {
  const res = await f.request(path + query, role, 'POST', typeof data === 'string' ? data : JSON.stringify(data),
    { 'Idempotency-Key': key, 'X-Admin-Confirmed': 'wechat-card-save', ...headers });
  expect(res.headers.get('cache-control')).toContain('no-store');
  const result = await res.json<{ status: number; msg: string; data: unknown }>();
  expect(JSON.stringify(result)).not.toMatch(/private-|test-token|ZX_PRIVATE|wx123456|400-888/);
  return result;
}
beforeAll(async () => {
  vi.stubGlobal('fetch', provider);
  f = await adminLegacyHttp([systemConfig, systemLog, wechatCard],
    [grant, view, 'wechat_content.manage', '7842', grant + ',7842', another]);
  session.mockReturnValue(f.session);
  f.env.PUBLIC_H5_ORIGIN = origin;
}, 30000);
afterAll(async () => { vi.unstubAllGlobals(); await f?.close(); });
beforeEach(async () => {
  key = crypto.randomUUID(); sent = []; provider.mockClear(); pin(appId + ':create');
  reply = async path => Response.json({ errcode: 0, ...(path === '/card/create' && { card_id: cardId }) });
  await f.exec('TRUNCATE system_config, system_log, wechat_card RESTART IDENTITY');
  await f.db.update(systemRole).set({ rules: grant }).where(eq(systemRole.id, 8100));
  await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100));
  await f.db.insert(systemConfig).values(Object.entries({ wechat_appid: appId, wechat_appsecret: 'private-secret',
    order_give_integral: '2', integral_max_num: '150', integral_ratio: '0.2999' })
    .map(([menuName, value]) => ({ menuName, value: JSON.stringify(value), status: 1 })));
});

it('requires an explicit channel, exact path, confirmation, scoped authority and a strict JSON body', async () => {
  expect(requiredAdminPermission('POST', path)).toBe(grant);
  expect(requiredAdminPermission('GET', path)).toBe(view);
  pin('');
  expect((await call()).status).toBe(501);
  pin(appId + ':create');
  for (const role of [view, 'wechat_content.manage','7842',grant + ',7842'])
    expect((await call(form, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await call(form, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  for (const headers of [{ 'X-Admin-Confirmed': '' }, { Origin: 'https://wrong.example.com' },
    { 'X-Store-Id': '3' }, { 'Idempotency-Key': 'fake' }]) expect((await call(form, grant, headers)).status).toBe(400);
  expect((await call(form, grant, {}, '?id=12')).status).toBe(400);
  for (const body of [{ ...form, card_id: 'forged' }, { ...form, custom_cell: [null] },
    { ...form, logo_url: 'https://other.example.com/uploads/x.png' }, { ...form, logo_url: '/uploads/../a.png' },
    { ...form, center_url: origin + '@example.com' }, { ...form, title: '长'.repeat(51) },
    { ...form, custom_cell: [{ ...form.custom_cell[0], user_id: 1 }] },
    JSON.stringify(form).replace('"title":','"tit\\u006ce":"重复","title":')])
    expect((await call(body)).status).toBe(400);
  for (const [field, msg] of [['brand_name','请输入商户名称'],['title','请输入卡券名称'],
    ['logo_url','请选择LOGO'],['service_phone','请输入正确手机号']])
    expect(await call({ ...form, [field]: '0' })).toMatchObject({ status:400, msg });
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id,8100));
  expect((await call()).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(provider).not.toHaveBeenCalled();
  expect(await f.db.select().from(systemLog)).toEqual([]);
});

it('creates once, activates before commit, retains the custom fields and replays the same receipt only', async () => {
  const created = await call();
  expect(created).toEqual({ status: 200, msg: '设置成功', data: null });
  expect(sent.map(call => call.path)).toEqual(['/card/create','/card/membercard/activateuserform/set']);
  expect(sent[0].body).toMatchObject({ card: { card_type:'MEMBER_CARD', member_card: {
    base_info: { brand_name: form.brand_name, title: form.title, logo_url: 'private-image', color: 'Color010',
      center_sub_title: '查看', sku: { quantity: 50000000 } },
    bonus_rule: { cost_money_unit: 100, increase_bonus: 2, max_increase_bonus: 150, reduce_money: 29 },
    custom_cell1: form.custom_cell[0] } } });
  expect(sent[1].body).toEqual({ card_id: cardId,
    required_form: { can_modify: false, common_field_id_list: ['USER_FORM_INFO_FLAG_MOBILE'] },
    optional_form: { can_modify: false, common_field_id_list: ['USER_FORM_INFO_FLAG_BIRTHDAY'] } });
  const rows = await f.db.select().from(wechatCard);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ cardId, title: form.title, logoUrl: form.logo_url, status: 1 });
  expect(JSON.parse(rows[0].especial!)).toMatchObject({ custom_cell: form.custom_cell, custom_cell1: form.custom_cell[0] });
  const count = provider.mock.calls.length;
  const listing = await (await f.request(path, view)).json();
  expect(listing).toMatchObject({ status: 200, data: { count: 1, catalog_authority: 'postgresql',
    remote_write_authority: 'legacy_channel_requires_verification', info: { title: form.title } } });
  expect(JSON.stringify(listing)).not.toMatch(/ZX_PRIVATE|private-image|400-888|wx123456/);
  expect(await call()).toEqual(created);
  expect((await call({ ...form, title: '修改' })).status).toBe(409);
  expect((await call(form, another)).status).toBe(409);
  expect(provider).toHaveBeenCalledTimes(count);
  const logs = await f.db.select().from(systemLog).orderBy(systemLog.id);
  expect(logs.map(r => r.action.split(':')[0])).toEqual(['pending','saved']);
  expect(JSON.stringify(logs)).not.toMatch(/private-|ZX_PRIVATE|400-888/);
});

it('updates only a pinned unique active card, without create-only fields or activation', async () => {
  await f.db.insert(wechatCard).values({ cardId, brandName: form.brand_name, title: '原卡', addTime: 20 });
  expect((await call()).status).toBe(409);
  pin(appId + ':update:' + cardId);
  expect((await call({ ...form, brand_name: '别家' })).status).toBe(409);
  await f.db.insert(wechatCard).values({ cardId, status: 0 });
  expect((await call()).status).toBe(409);
  await f.db.update(wechatCard).set({ cardId: 'ZX_OTHER_0422', status: 1 }).where(eq(wechatCard.id, 2));
  expect((await call()).status).toBe(409);
  expect(provider).not.toHaveBeenCalled();
  await f.db.update(wechatCard).set({ isDel: 1 }).where(eq(wechatCard.id, 2));
  await f.db.delete(systemConfig).where(eq(systemConfig.menuName,'integral_ratio'));
  expect((await call({ ...form, background_pic_url: '/uploads/cover.png' })).status).toBe(200);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ path: '/card/update', body: { card_id: cardId, member_card: { background_pic_url: 'private-image' } } });
  const member = sent[0].body.member_card as Record<string,unknown>;
  for (const field of ['brand_name','sku','use_custom_code']) expect(member.base_info).not.toHaveProperty(field);
  expect(member).not.toHaveProperty('bonus_rule');
  expect((await f.db.select().from(wechatCard).where(eq(wechatCard.id,1)))[0]).toMatchObject({ cardId, addTime:20, title:form.title });
});

it.each(['missing-id','activation','duplicate','revoked','timeout'])('blocks replay after %s without publishing local state', async failure => {
  reply = async path => {
    if (failure === 'timeout') throw Error('private-response');
    if (failure === 'duplicate') return new Response('{"errcode":1,"errcode":0,"card_id":"ZX_PRIVATE_0421"}',
      { headers: { 'content-type': 'application/json' } });
    if (failure === 'missing-id') return Response.json({ errcode: 0 });
    if (failure === 'revoked') await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id,8100));
    return Response.json(path === '/card/create' ? { errcode:0, card_id:cardId } : { errcode:1, errmsg:'private-failure' });
  };
  expect((await call()).status).toBe(503);
  const count = provider.mock.calls.length;
  expect(sent).toHaveLength(failure === 'activation' ? 2 : 1);
  key = crypto.randomUUID();
  expect((await call(form, another)).status).toBe(409);
  expect(provider).toHaveBeenCalledTimes(count);
  expect(await f.db.select().from(wechatCard)).toEqual([]);
  expect((await f.db.select().from(systemLog)).map(row => row.action.split(':')[0])).toEqual(['pending']);
});

it('does not strand a reservation when the token or an input image is unavailable', async () => {
  provider.mockImplementationOnce(async () => Response.redirect('https://other.example.com', 302));
  expect((await call()).status).toBe(503);
  expect(await f.db.select().from(systemLog)).toEqual([]);
  expect(sent).toEqual([]);
  expect((await call()).status).toBe(200);
});

it('rolls back the card and completion receipt together on local failure after activation', async () => {
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_saved CHECK (action NOT LIKE 'saved:%')");
  try {
    expect((await call()).status).not.toBe(200);
    expect(sent.map(item => item.path)).toEqual(['/card/create','/card/membercard/activateuserform/set']);
    expect(await f.db.select().from(wechatCard)).toEqual([]);
    expect((await f.db.select().from(systemLog)).map(row => row.action.split(':')[0])).toEqual(['pending']);
    expect((await call()).status).toBe(409);
    expect(sent).toHaveLength(2);
  } finally {
    await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_saved');
  }
});

it('reserves across operators while a create call is still outstanding', async () => {
  let second = 0;
  reply = async path => {
    if (path === '/card/create') {
      second = (await call(form, another, { 'Idempotency-Key': crypto.randomUUID() })).status;
      return Response.json({ errcode: 0, card_id: cardId });
    }
    return Response.json({ errcode: 0 });
  };
  expect((await call()).status).toBe(200);
  expect(second).toBe(409);
  expect(sent.map(item => item.path)).toEqual(['/card/create','/card/membercard/activateuserform/set']);
});

it('records an explicit permission refusal, replays it, and allows a newly confirmed operation', async () => {
  reply = async () => Response.json({ errcode:48001, errmsg:'private-channel-denied' });
  const first = await call();
  expect(first).toMatchObject({ status:503, msg:'公众号拒绝会员卡操作，请核对渠道权限后重新确认' });
  expect(await call()).toEqual(first);
  expect(sent).toHaveLength(1);
  expect(await f.db.select().from(wechatCard)).toEqual([]);
  expect((await f.db.select().from(systemLog).orderBy(systemLog.id)).map(r => r.action.split(':')[0]))
    .toEqual(['pending','rejected']);
  key = crypto.randomUUID();
  reply = async path => Response.json({ errcode: 0, ...(path === '/card/create' && { card_id: cardId }) });
  expect((await call()).status).toBe(200);
  expect(sent.map(call => call.path)).toEqual(['/card/create','/card/create','/card/membercard/activateuserform/set']);
});

it.each(['contradiction','activation','http','success-message'])('keeps the reservation for a %s despite an account error code', async mode => {
  reply = async path => {
    if (mode === 'activation' && path === '/card/create') return Response.json({ errcode:0, card_id:cardId });
    return Response.json({ errcode:48001, errmsg:mode === 'success-message' ? 'ok' : 'private-channel-denied',
      ...(mode === 'contradiction' && { card_id:cardId }) }, { status: mode === 'http' ? 502 : 200 });
  };
  expect((await call()).status).toBe(503);
  key = crypto.randomUUID();
  expect((await call()).status).toBe(409);
  expect(await f.db.select().from(wechatCard)).toEqual([]);
  expect((await f.db.select().from(systemLog)).map(r => r.action.split(':')[0])).toEqual(['pending']);
});

it.each(['1e-400','48001.000000000001'])('keeps an ambiguous numeric response %s pending', async code => {
  reply = async path => {
    if (path !== '/card/create') return Response.json({errcode:0});
    const receipt = code === '1e-400' ? '"card_id":"ZX_PRIVATE_0421"' : '"errmsg":"private-failure"';
    return new Response('{"errcode":' + code + ',' + receipt + '}', {headers:{'content-type':'application/json'}});
  };
  expect((await call()).status).toBe(503);
  key = crypto.randomUUID();
  expect((await call()).status).toBe(409);
  expect(sent).toHaveLength(1);
  expect(await f.db.select().from(wechatCard)).toEqual([]);
});
