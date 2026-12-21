import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { articleContent, legacyCategory, qrcode, systemArticle, systemLog, systemMenus, systemRole, user, userLabel,
  wechatMedia, wechatNewsCategory, wechatQrcode, wechatQrcodeCate, wechatReply } from '@/models/schema';
import * as contentService from '@/services/admin/AdminLegacyWechatContentService';
import * as infoService from '@/services/admin/AdminLegacyWechatQrcodeInfoService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { OfficialAccountQrcodeService } from '@/services/wechat/OfficialAccountQrcodeService';
import { normalizeChannelInput, WechatQrcodeAdminService } from '@/services/wechat/WechatQrcodeAdminService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const base = '/adminapi/app/wechat_qrcode/info/';
const manage = 'wechat_qrcode.manage', view = 'wechat_qrcode.view', both = manage + ',wechat_content.view';
const editor = manage + ',wechat_content.manage', other = 'wechat_content.manage,user.manage,label.manage,speechcraft.manage';
const numeric = '17011,17012,17013', roles = [manage, view, both, editor, other, numeric];
const text = { content: '本地回复\n下一行' }, link = { content: 'https://shop.example.test/help' };
const picture = { src: '/static/image.png', media_id: 'image-one' }, voice = { src: '/static/sound.mp3', media_id: 'voice-one' };
const news = { id: 601, title: '图文', synopsis: '摘要', image: '/static/a.png', image_input: ['/static/a.png'],
  url: '/pages/extension/news_details/index?id=601' };
function stored(type: string, data: unknown) {
  return { type, data: JSON.stringify(data), content: JSON.stringify(type === 'news' ? { list: data } : data) };
}
const channel = { uid: 11, name: '线下渠道', cateId: 21, labelId: '53,51', image: 'https://provider.invalid/show?ticket=private-code',
  status: 1, continueTime: 30, ...stored('text', text) };
const tables = [articleContent, legacyCategory, qrcode, systemArticle, systemLog, user, userLabel, wechatMedia,
  wechatNewsCategory, wechatQrcode, wechatQrcodeCate, wechatReply];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const forbidden = [
  vi.spyOn(OfficialAccountQrcodeService.prototype, 'status'), vi.spyOn(OfficialAccountQrcodeService.prototype, 'requestPermanent'),
  vi.spyOn(OfficialAccountQrcodeService.prototype, 'requestTemporaryProduct'), vi.spyOn(WechatQrcodeAdminService.prototype, 'channelDetail'),
  vi.spyOn(WechatQrcodeAdminService.prototype, 'saveChannel'), vi.spyOn(WechatQrcodeAdminService.prototype, 'provisionChannel'),
];
async function snapshot() {
  return Promise.all(tables.map(table => f.db.select().from(table)));
}
let before: Awaited<ReturnType<typeof snapshot>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external calls'));
  f = await adminLegacyHttp(tables, roles);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values(['<id>', ':id', '101'].map((suffix, i) =>
    ({ id: 17011 + i, authType: 2, methods: 'GET', apiUrl: base + suffix })));
  await f.db.insert(user).values([
    { uid: 11, nickname: '推广员', account: 'private-account', avatar: '/api/assets/1?token=private-avatar' },
    { uid: 12, nickname: '乙', avatar: '/static/avatar.png' }, { uid: 13, status: 0 }, { uid: 14, isDel: 1 },
    { uid: 15, deleteTime: new Date('2025-01-01T00:00:00Z') },
  ]);
  await f.db.insert(legacyCategory).values([
    { id: 10, name: '平台' }, { id: 11, name: 'private-tenant', ownerId: 3 }, { id: 12, isShow: 0 }, { id: 13, group: 5 },
  ]);
  await f.db.insert(userLabel).values([
    { id: 51, labelCate: 10, name: 'private-name', tagId: 'private-tag' }, { id: 52, labelCate: 10, relationId: 5 },
    { id: 53, labelCate: 10 }, { id: 54, labelCate: 10, status: 0 }, { id: 55, labelCate: 11 },
    { id: 56, labelCate: 12 }, { id: 57, labelCate: 13 }, { id: 58, labelCate: 10, type: 1 },
  ]);
  await f.db.insert(wechatQrcodeCate).values([{ id: 21 }, { id: 22, isDel: 1 }]);
  await f.db.insert(wechatReply).values({id:101, type:'text', status:1, hide:0});
  await f.db.insert(qrcode).values({ thirdType: 'wechatqrcode', thirdId: 101, ticket: 'private-ticket',
    url: channel.image, qrcodeUrl: 'private-url' });
  await f.db.insert(wechatMedia).values([
    { type: 'image', mediaId: picture.media_id, path: picture.src, url: 'private-provider' },
    { type: 'voice', mediaId: voice.media_id, path: voice.src },
    { type: 'image', mediaId: 'temp', path: picture.src, temporary: 1 },
    { type: 'image', mediaId: 'signed', path: '/static/image.png?token=private' },
  ]);
  await f.db.insert(systemArticle).values([
    { id: 601, title: news.title, synopsis: news.synopsis, imageInput: news.image, shareTitle: 'private-title' },
    { id: 602, title: '尾篇', content: '<p>正文</p>' }, { id: 603, title: 'private-cms', cid: 1 },
    { id: 604, title: news.title, synopsis: news.synopsis, imageInput: news.image, content: '<p>仅停用组</p>' },
  ]);
  await f.db.insert(articleContent).values({ nid: 601, content: '<p>private-body</p>' });
  await f.db.insert(wechatNewsCategory).values([
    { id: 701, newId: '601,602' }, { id: 702, newId: '604', status: 0 }, { id: 703, newId: '604,603' },
  ]);
  await f.db.insert(wechatQrcode).values([
    { ...channel, id: 101 }, { ...channel, id: 102, uid: 12, status: 0, ...stored('url', link) },
    { ...channel, id: 103, ...stored('image', picture), data: JSON.stringify({ media_id: picture.media_id, src: picture.src }) },
    { ...channel, id: 104, ...stored('voice', voice) }, { ...channel, id: 105, ...stored('news', news) },
    { ...channel, id: 106, isDel: 1 },
  ]);
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  before = await snapshot();
});
afterEach(async () => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  for (const spy of forbidden) expect(spy).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); }, 30000);

async function get(id: number | string, role: string | null = manage) {
  const response = await f.request(base + id, role);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  const result = await response.json() as { status: number; msg: string; data: { info: Record<string, unknown> } };
  expect(JSON.stringify(result)).not.toMatch(/private-|ticket|qrcodeUrl|provider|phone|password|account|INSERT |SELECT |constraint/iu);
  return result;
}

it('allows only explicit channel management for the historic editing URL, never raw numeric menus or unrelated grants', async () => {
  for (const suffix of [':id', '101']) {
    for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, base + suffix)).toBe(manage);
    for (const verb of ['POST', 'PUT', 'DELETE']) expect(requiredAdminPermission(verb, base + suffix)).toBeNull();
  }
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).toEqual([]);
  for (const denied of [null, 'customer', other, numeric, view]) {
    const code = denied === null ? ApiErrorCode.ERR_LOGIN : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect(await get(101, denied)).toMatchObject({ status: code, data: null });
  }
  expect((await f.request('/api/admin/app/wechat_qrcode/info/101', manage)).status).toBe(404);
  expect(session).not.toHaveBeenCalled();
});

it('projects exactly the fields used by the channel editor, including disabled channels and safe fallback avatars', async () => {
  const first = await get(101);
  expect(first.status, first.msg).toBe(200);
  expect(first.data).toEqual({ info: { id: 101, name: channel.name, uid: 11, cate_id: 21, labelIds: [53, 51], time: 30,
    status: 1, nickname: '推广员', avatar: '', type: 'text', data: text } });
  expect((await get(102)).data).toEqual({ info: { ...first.data.info, id: 102, status: 0, uid: 12, nickname: '乙',
    avatar: '/static/avatar.png', type: 'url', data: link } });
  const head = await f.request(base + '101', manage, 'HEAD');
  expect(head.status).toBe(200); expect(head.headers.get('Cache-Control')).toBe('private, no-store');
  expect(await head.text()).toBe('');
});

it('round-trips the exact permanent media and active local first-article snapshots only with content access', async () => {
  const original = contentService.verifyLocalWechatReplyInSnapshot;
  const source = vi.spyOn(contentService, 'verifyLocalWechatReplyInSnapshot').mockImplementation(async (tx, reply) => {
    const [mode] = await tx.execute(sql`SELECT current_setting('transaction_read_only') AS mode, current_setting('transaction_isolation') AS isolation`);
    expect(mode).toMatchObject({ mode: 'on', isolation: 'repeatable read' });
    return original(tx, reply);
  });
  try {
    for (const id of [103, 104, 105]) expect(await get(id)).toMatchObject({ status: 400011, data: null });
    expect(source).not.toHaveBeenCalled();
    for (const [id, type, data] of [[103, 'image', picture], [104, 'voice', voice], [105, 'news', news]] as const) {
      const result = await get(id, id === 104 ? editor : both);
      expect(result.status, result.msg).toBe(200);
      const item = result.data.info;
      expect(item).toMatchObject({ id, type, data });
      expect(normalizeChannelInput({ ...item, content: type === 'news' ? { list: item.data } : item.data }).data).toEqual(data);
    }
    expect(source).toHaveBeenCalledTimes(3);
  } finally { source.mockRestore(); }
});

it('rejects malformed IDs, any query and request framing, keeping generation and save routes unavailable', async () => {
  for (const suffix of ['0', '01', '%31', '2147483648', '123456789012', '101?uid=12', '101?x=%ff', '101?a=1&a=2'])
    expect(await get(suffix)).toMatchObject({ status: 400, data: null });
  const framed = await f.request(base + '101', manage, 'GET', undefined, { 'content-length': '1' });
  expect(await framed.json()).toMatchObject({ status: 400, data: null });
  const inactive = await f.request('/adminapi/app/wechat_qrcode/save/101', editor, 'POST');
  expect(await inactive.json()).toMatchObject({ status: 400011, data: null });
  // A live channel with the same numeric id is not a reply ticket.
  const reply = await f.request('/adminapi/app/wechat/code_reply/101', editor, 'GET');
  expect(await reply.json()).toMatchObject({status:200, data:{id:101,status:'pending',url:''}});
  const channelOnly = await f.request('/adminapi/app/wechat/code_reply/101', manage, 'GET');
  expect(await channelOnly.json()).toMatchObject({status:400011, data:null});
  for (const [path, verb] of [['wechat/code_reply/101', 'POST'], ['wechat_qrcode/provision/101', 'POST'], ['wechat_qrcode/save/101', 'PUT']]) {
    const response = await f.request('/adminapi/app/' + path, editor, verb);
    expect(await response.json()).toMatchObject({ status: 501 });
  }
});

async function unavailable(changes: Partial<typeof wechatQrcode.$inferInsert>[]) {
  const missing = await get(999, both);
  expect(missing).toMatchObject({ status: 404, data: null });
  expect(await get(106, both)).toEqual(missing);
  const ids = changes.map((_, i) => 1000 + i);
  await f.db.insert(wechatQrcode).values(changes.map((change, i) => ({ ...channel, ...change, id: ids[i] })));
  try {
    for (const id of ids) expect(await get(id, both), String(id)).toEqual(missing);
  } finally {
    await f.db.delete(wechatQrcode).where(inArray(wechatQrcode.id, ids));
  }
}

it('hides every missing, retired, tenant or noncanonical relation without a partial label list', async () => {
  await unavailable([
    ...[0, 13, 14, 15, 999].map(uid => ({ uid })), ...[22, 999].map(cateId => ({ cateId })),
    ...['', '51,51', '051', '51,', '51,52', '54', '55', '56', '57', '58', '999', '2147483648'].map(labelId => ({ labelId })),
    { continueTime: 10001 }, { status: 2 },
  ]);
});

it('refuses unknown JSON, malformed or oversized snapshots, stale copies, private links and unsafe text', async () => {
  await unavailable([
    { data: null }, { content: '[' }, { data: '{"content":"wrong"}' }, { data: '{"content":"first","content":"本地回复"}' },
    { content: JSON.stringify({ ...text, ticket: 'private-token' }) }, { data: ' '.repeat(131073) + JSON.stringify(text) },
    stored('text', { content: '<script>private-script</script>' }), stored('text', { content: 'https://x.test/path?ticket=private' }),
    stored('unknown', text), stored('text', { content: 'token:private' }),
    ...['http://x.test/path', 'https://x.test/?token=private', 'https://secret@x.test/a', 'https://x.test/api/assets/1',
      'https://bucket.r2.cloudflarestorage.com/a', 'https://127.0.0.1/path'].map(content => stored('url', { content })),
  ]);
});

it('does not substitute arbitrary IDs for imported public media or accept a non-first or stale news snapshot', async () => {
  await unavailable([
    stored('image', { ...picture, src: '/static/wrong.png' }), stored('image', { ...picture, media_id: 'temp' }),
    stored('voice', picture), stored('image', { media_id: 'signed', src: '/static/image.png?token=private' }),
    stored('news', { ...news, title: '旧标题' }), stored('news', { ...news, id: 602, url: '/pages/extension/news_details/index?id=602' }),
    stored('news', { ...news, id: 604, url: '/pages/extension/news_details/index?id=604' }),
    stored('news', { ...news, image: '/api/assets/1', image_input: ['/api/assets/1'] }),
  ]);
});

it('checks the live role again after authentication, before presenting any channel data', async () => {
  const original = infoService.channelEditInfo, entry = vi.spyOn(infoService, 'channelEditInfo');
  const id = 8100 + roles.indexOf(both);
  try {
    for (const rules of [manage, 'wechat_content.view']) {
      entry.mockImplementationOnce(async (...args) => {
        await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, id));
        return original(...args);
      });
      expect(await get(103, both)).toMatchObject({ status: 400011, data: null });
      await f.db.update(systemRole).set({ rules: both }).where(eq(systemRole.id, id));
    }
  } finally {
    entry.mockRestore(); await f.db.update(systemRole).set({ rules: both }).where(eq(systemRole.id, id));
  }
});

it('fails closed on source lookup errors with no private diagnostics or fallback to an unverified reply', async () => {
  const source = vi.spyOn(contentService, 'verifyLocalWechatReplyInSnapshot').mockRejectedValueOnce(Error('private-diagnostic'));
  try { expect(await get(103, both)).toMatchObject({ status: 500, data: null }); }
  finally { source.mockRestore(); }
});
