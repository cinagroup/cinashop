import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { storeProduct, systemAdmin, systemAttachment, systemConfig, systemMenus, systemRole, video, videoComment } from '@/models/schema';
import { ShortVideoService } from '@/services/activity/ShortVideoService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const root = '/adminapi/marketing/video/', list = root + 'index', info = root + 'info/';
const comments = root + 'comment', reply = comments + '/reply/';
const viewer = 'short_video.view', moderator = 'short_video_comment.view', activity = 'activity.view';
const clips = viewer + ',' + activity, all = clips + ',' + moderator;
const names = [list, info + 1, comments + '?video_id=1', reply + 11];
const menus = names.map((url, i) => ({ id: 91520 + i, apiUrl: url.split('?')[0], methods: 'GET', type: 1,
  authType: 2, access: 1, uniqueAuth: i < 2 ? viewer : moderator }));
const numeric = menus.map(row => row.id).join(',');
const denied = [numeric + ',activity.manage', 'activity.manage', 'attachment.manage,product.manage,community.manage',
  viewer, moderator, viewer + ',' + moderator, moderator + ',' + activity];
const key = crypto.randomUUID();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => [await f.db.select().from(video).orderBy(video.id),
  await f.db.select().from(videoComment).orderBy(videoComment.id), await f.db.select().from(storeProduct).orderBy(storeProduct.id),
  await f.db.select().from(systemAttachment).orderBy(systemAttachment.attId), await f.db.select().from(systemConfig).orderBy(systemConfig.id)];
let before: Awaited<ReturnType<typeof snapshot>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([video, videoComment, storeProduct, systemAttachment, systemConfig],
    [all, clips, ...denied, viewer + ',' + moderator + ',activity.manage'], key);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values(menus);
  await f.db.insert(systemConfig).values([
    { id: 1, menuName: 'video_func_status', value: '1', sort: 3 },
    { id: 2, menuName: 'video_func_status', value: '0', sort: 1 },
    { id: 3, menuName: 'video_func_status', value: '0', isStore: 1, sort: 4 },
  ]);
  const mp4 = { name: 'attachments/admin/1/2026/02/12345678-1234-4567-8abc-123456789012.mp4', imageType: 8, fileType: 2, attType: 'video/mp4' };
  await f.db.insert(systemAttachment).values([
    { ...mp4, attId: 51, attDir: '/api/assets/51' },
    { ...mp4, attId: 52, attDir: '/api/assets/52', type: 4, relationId: 5 },
    { attId: 53, imageType: 8, name: 'attachments/admin/1/PRIVATE.png', attDir: '/api/assets/53', attType: 'image/png' },
  ]);
  const item = { isVerify: 1, price: '5.60', storeInfo: 'PRIVATE-value', cost: '1.00' };
  await f.db.insert(storeProduct).values([
    { ...item, id: 61, storeName: '瓷杯' }, { ...item, id: 62, storeName: '茶壶' },
    ...[{ isShow: 0 }, { isDel: 1 }, { isVerify: 0 }, { type: 2, relationId: 4 }, { merId: 1 }, { pid: 61 }]
      .map((patch, i) => ({ ...item, id: 63 + i, storeName: 'PRIVATE-product', ...patch })),
  ]);
  await f.db.insert(video).values([
    { id: 1, desc: '茶具介绍', sort: 9, playNum: 12, commentNum: 901, addTime: 1704067200,
      image: '/api/assets/53', videoUrl: '/api/assets/51', productId: '62,61,62,63,64,65,66,67,68,999,PRIVATE' },
    { id: 2, desc: '138-1234-5678', sort: 1, isRecommend: 1, image: 'https://PRIVATE.invalid/img', videoUrl: '/api/assets/52' },
    { id: 3, desc: '普通视频', sort: 1, image: '/api/assets/53?signature=PRIVATE', videoUrl: 'https://PRIVATE.invalid/movie' },
    ...[{ isShow: 0 }, { isDel: 1 }, { isVerify: 0 }, { isVerify: -1 }, { type: 2 }, { relationId: 3 }]
      .map((patch, i) => ({ id: 4 + i, sort: 99, desc: 'PRIVATE-draft', ...patch })),
  ]);
  const comment = { uid: 71, videoId: 1, nickname: 'PRIVATE-user', ip: '10.0.0.1', city: 'PRIVATE-city',
    avatar: 'https://PRIVATE.invalid/avatar', addTime: 1704067200, content: 'PRIVATE-reply' };
  await f.db.insert(videoComment).values([
    { ...comment, id: 11, content: '请问尺寸' }, { ...comment, id: 12, content: '13812345678' },
    { ...comment, id: 13, isDel: 1 }, { ...comment, id: 14, type: 1 }, { ...comment, id: 15, videoId: 4 },
    { ...comment, id: 16, relationId: 3 }, { ...comment, id: 17, content: 'x'.repeat(4097) },
    { ...comment, id: 21, pid: 11, content: '直径八厘米' }, { ...comment, id: 22, pid: 11, content: '谢谢' },
    { ...comment, id: 23, pid: 11, videoId: 2 }, { ...comment, id: 24, pid: 11, isDel: 1 },
    { ...comment, id: 25, pid: 11, type: 2 }, { ...comment, id: 26, pid: 11, relationId: 4 },
    { ...comment, id: 27, pid: 13 }, { ...comment, id: 28, pid: 21 }, { ...comment, id: 29, pid: 29 },
    { ...comment, id: 30, pid: 999 },
  ]);
  before = await snapshot();
}, 30000);
afterEach(async () => {
  expect(await snapshot()).toEqual(before);
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function get(path: string, role: string | null = all) {
  const response = await f.request(path, role);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const result = await response.json<{ status: number; data: unknown }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|1381234|138-1234|10\.0\.0\.1|nickname|avatar|user_phone|"uid"|"customer"|"city"|comment_num|store_info|"cost"|relation_id|attachments\//i);
  return result;
}

it('requires explicit read actions, existing marketing authority and an extra comment grant for both thread views', async () => {
  const service = new AdminPermissionService(f.session.container);
  const keys = await service.resolveRulePermissionKeys(numeric);
  for (const action of [viewer, moderator]) {
    expect(keys).not.toContain(action);
    expect(service.permissionTree().filter(parent => parent.children.some(node => node.key === action)).map(row => row.key)).toEqual(['activity']);
  }
  for (const [i, path] of names.entries()) {
    const plain = path.split('?')[0];
    for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, plain)).toBe(i < 2 ? viewer : moderator);
    for (const verb of ['POST', 'PUT', 'DELETE']) {
      if (verb === 'POST' && plain === reply + 11) {
        expect(requiredAdminPermission(verb, plain)).toBe('short_video_reply.manage');
        expect((await (await f.request(plain, all, verb, '{}')).json<{ status: number }>()).status).toBe(ApiErrorCode.ERR_AUTH);
      } else expect(requiredAdminPermission(verb, plain)).toBeNull();
    }
    for (const role of [null, 'customer', ...denied]) {
      const code = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect((await get(path, role)).status, path + ' ' + role).toBe(code);
    }
    expect((await get(path, clips)).status).toBe(i < 2 ? 200 : ApiErrorCode.ERR_AUTH);
    expect((await get(path, viewer + ',' + moderator + ',activity.manage')).status).toBe(200);
    const head = await f.request(path, all, 'HEAD');
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), all)).status).toBe(404);
  }
}, 15000);

it('looks up the requested video without mutating play history and only signs verified platform assets', async () => {
  const publicRows = await new ShortVideoService(f.session.container, { APP_KEY: key } as Env).listDiy(0, {});
  const original = publicRows.list.find(row => row.id === 1)!;
  expect(original).toMatchObject({ desc: '茶具介绍', play_num: 12, add_time: '2024-01-01 08:00:00' });
  const result = await get(info + '1');
  expect(result).toMatchObject({ status: 200, data: {
    id: original.id, desc: original.desc, play_num: original.play_num, add_time: original.add_time,
    image: expect.stringMatching(/^\/api\/assets\/53\?expires=\d+&signature=/),
    video_url: expect.stringMatching(/^\/api\/assets\/51\?expires=\d+&signature=/),
    product_id: ['62', '61'], product_num: 2, product_info: [
      { id: 62, store_name: '茶壶', price: '5.60' }, { id: 61, store_name: '瓷杯', price: '5.60' },
    ],
  } });
  expect(await get(info + '2')).toMatchObject({ data: { id: 2, desc: '', desc_hidden: true, image: '', video_url: '' } });
  expect(await get(info + '3')).toMatchObject({ data: { id: 3, image: '', video_url: '' } });
  for (const id of [4, 5, 6, 7, 8, 9, 99]) expect((await get(info + id)).status).toBe(404);
});

it('counts only in-scope clips and preserves storefront sort, latest and recommended ordering', async () => {
  expect(await get(list)).toMatchObject({ status: 200, data: { count: 3, page: 1, limit: 10, list: [{ id: 1 }, { id: 3 }, { id: 2 }] } });
  expect(await get(list + '?limit=1&page=3')).toMatchObject({ data: { count: 3, list: [{ id: 2 }] } });
  expect(await get(list + '?order_type=1')).toMatchObject({ data: { list: [{ id: 3 }, { id: 2 }, { id: 1 }] } });
  expect(await get(list + '?order_type=2')).toMatchObject({ data: { count: 1, list: [{ id: 2 }] } });
  expect(await get(list + '?page=2')).toMatchObject({ data: { count: 3, list: [] } });
});

it('checks both the video and the live root when resolving a reply, including count and redaction', async () => {
  expect(await get(comments + '?video_id=1')).toMatchObject({ status: 200, data: {
    video_id: 1, pid: 0, count: 3, list: [{ id: 17, content: '', content_hidden: true },
      { id: 12, content: '', content_hidden: true }, { id: 11, content: '请问尺寸', reply_count: 2 }],
  } });
  const thread = await get(reply + 11);
  expect(thread).toMatchObject({ data: { pid: 11, video_id: 1, count: 2, list: [
    { id: 22, content: '谢谢', reply_count: 0 }, { id: 21, content: '直径八厘米', reply_count: 0 },
  ] } });
  expect(await get(reply + '21?video_id=1')).toEqual(thread);
  expect(await get(reply + '11?page=2&limit=1')).toMatchObject({ data: { count: 2, list: [{ id: 21 }] } });
  expect(await get(reply + 12)).toMatchObject({ data: { count: 0, list: [] } });
  for (const id of [13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 99]) expect((await get(reply + id)).status, String(id)).toBe(404);
  expect((await get(reply + '11?video_id=2')).status).toBe(404);
  expect((await get(comments + '?video_id=4')).status).toBe(404);
});

it('does not expose a partial page on malformed scope or excessive product associations', async () => {
  for (const path of [info + '0', info + '%31', info + '1?page=1', list + '?limit=11', list + '?order_type=3',
    list + '?order_type=1&order_type=2', list + '?page=1002', list + '?relation_id=3', comments, comments + '?video_id=01',
    comments + '?video_id=1&limit=21', reply + '21?pid=11', reply + '11?uid=3'])
    expect((await get(path)).status, path).toBe(400);
  const [original] = await f.db.select().from(video).where(eq(video.id, 1));
  try {
    for (const productId of ['x'.repeat(2049), Array(101).fill('61').join(',')]) {
      await f.db.update(video).set({ productId }).where(eq(video.id, 1));
      for (const path of [list, info + '1']) expect((await get(path)).status).toBe(400);
    }
  } finally { await f.db.update(video).set({ productId: original.productId }).where(eq(video.id, 1)); }
});

it('respects the selected platform switch and current privilege rather than a cached menu grant', async () => {
  try {
    for (const value of ['0', '"0"', 'false', '2', '[]', '"unexpected"']) {
      await f.db.update(systemConfig).set({ value }).where(eq(systemConfig.id, 1));
      expect(await get(list)).toMatchObject({ status: 200, data: { count: 0, list: [] } });
      for (const path of names.slice(1)) expect((await get(path)).status).toBe(404);
    }
  } finally { await f.db.update(systemConfig).set({ value: '1' }).where(eq(systemConfig.id, 1)); }
  try {
    await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8100));
    for (const path of names) expect((await get(path)).status).toBe(ApiErrorCode.ERR_AUTH);
  } finally { await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100)); }
  for (const rules of [clips, viewer + ',' + moderator, moderator + ',' + activity]) {
    const db = f.session.container.db, run = db.transaction.bind(db);
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
      return run(callback);
    });
    try {
      expect((await get(reply + 11)).status).toBe(ApiErrorCode.ERR_AUTH);
      expect(gate).toHaveBeenCalledOnce();
    } finally {
      gate.mockRestore();
      await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100));
    }
  }
});

it('does not pass through arbitrary site paths, signed ticket copies, mismatched kinds or non-platform media', async () => {
  const [original] = await f.db.select().from(video).where(eq(video.id, 1));
  try {
    for (const [image, videoUrl] of [['/adminapi/system/file', '/adminapi/system/file'], ['/api/assets/51', '/api/assets/53'],
      ['/api/assets/52', '/api/assets/52'], ['/api/assets/53?expires=1&signature=PRIVATE', '/api/assets/51?expires=1&signature=PRIVATE'],
      ['/api/assets/2147483648', '/api/assets/2147483648']]) {
      await f.db.update(video).set({ image, videoUrl }).where(eq(video.id, 1));
      expect(await get(info + 1)).toMatchObject({ status: 200, data: { image: '', video_url: '' } });
    }
  } finally { await f.db.update(video).set({ image: original.image, videoUrl: original.videoUrl }).where(eq(video.id, 1)); }
});

it('hides common contact markers and link formats in public free text without hiding the thread', async () => {
  try {
    for (const content of ['微信号 PRIVATE', '一三八零零零零', 'ＷＷＷ．PRIVATE.invalid', '请看//PRIVATE', '电话 12345']) {
      await f.db.update(videoComment).set({ content }).where(eq(videoComment.id, 22));
      expect(await get(reply + 11)).toMatchObject({ status: 200, data: { count: 2, list: [
        { id: 22, content: '', content_hidden: true }, { id: 21, content: '直径八厘米' },
      ] } });
    }
  } finally { await f.db.update(videoComment).set({ content: '谢谢' }).where(eq(videoComment.id, 22)); }
});
