import { createHmac } from 'node:crypto';
import { getTableColumns } from 'drizzle-orm';
import { systemAttachment } from '../src/models/schema/attachment';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import type { Container } from '../src/lib/di';
import { encryptWechatReply, wechatXmlText } from '../src/services/wechat/WechatCallbackCrypto';
import type { WechatCallbackEvent } from '../src/models/schema';
import { readPersistedSeckillQrCallbackNews, readSeckillQrCallbackNews } from '../src/services/wechat/SeckillQrCallbackNews';

const time = 1_800_000_000;
const appId = 'fixture-official';
const token = 'fixture-token';
const key = Buffer.alloc(32, 0x2c).toString('base64').slice(0, -1);
const origin = 'https://shop.example.test';
const ticket = 'synthetic-recorded-ticket';
const owner = { activityId: 21, baseProductId: 17, ownerType: 0, ownerRelationId: 0 };
const row = {
  ...owner, thirdType: 'seckill-21-8-09:00-1', thirdId: 8, requestTime: '09:00', requestStatus: '1',
  issuedAt: time - 4, expiresAt: time + 9, ttl: 13,
};
type Changes = { type?: string; scene?: string; scannedAt?: number; ticket?: string; account?: string };
async function envelope(changes: Changes = {}) {
  const body = '<xml><ToUserName>official</ToUserName><FromUserName>scanner-only</FromUserName>' +
    '<MsgType>event</MsgType><Event>' + (changes.type ?? 'SCAN') + '</Event><EventKey>' + (changes.scene ?? '8') +
    '</EventKey><CreateTime>' + (changes.scannedAt ?? time) + '</CreateTime><Ticket>' + (changes.ticket ?? ticket) + '</Ticket></xml>';
  const outer = await encryptWechatReply(body, token, key, changes.account ?? appId, String(time), 'nonce');
  return { outer, query: { signature: '', msgSignature: wechatXmlText(outer,'MsgSignature')!, nonce: 'nonce', timestamp: String(time) } };
}

function fixture(productOwner = owner) {
  vi.spyOn(Date,'now').mockReturnValue(time * 1000);
  const records = [{ ...row, ...productOwner }];
  const asset = { attId: 43, type: 1, relationId: 0, moduleType: 1, fileType: 1, imageType: 8,
    name: 'attachments/admin/1/cover.png', attDir: '/api/assets/43', attType: 'image/png' };
  const observations = { visible: true, storeVisible: true, safe: true, account: appId, ticketError: false, image: '/static/seckill.png' };
  const reads: string[] = [];
  let transactions = 0;
  let active = false;
  const db = drizzle(async (sql, params) => {
    expect(active).toBe(true);
    reads.push(sql);
    let result: Record<string, unknown>[];
    if (sql.startsWith('SET ')) result = [];
    else if (sql.includes('pg_catalog.pg_class')) result = [{ safe: observations.safe }];
    else if (sql.includes('FROM ONLY public.seckill_default_qr_ticket_v1')) {
      expect(sql).toContain('WHERE app_id=$1 AND ticket=$2 AND attempt IS NULL LIMIT 2');
      if (observations.ticketError) throw Error('driver with secret ' + ticket);
      result = params[0] === appId && params[1] === ticket ? records : [];
    } else if (sql.includes('JOIN ONLY public.store_product p')) {
      result = observations.visible ? [{ ...productOwner, parentId: 0, productType: 0 }] : [];
    } else if (sql.includes('FROM ONLY public.system_store ')) {
      expect(sql).toContain('AND is_show=1 AND is_del=0 AND is_store=1');
      expect(params).toEqual([productOwner.ownerRelationId]);
      result = observations.storeVisible ? [{ id: productOwner.ownerRelationId }] : [];
    } else if (sql.includes('from "system_attachment"')) {
      expect(sql).toMatch(/"att_id" in \(\$1\).*"file_type" = \$2.*"module_type" = \$3.*"image_type" = \$4/);
      const match = [asset.attId, asset.fileType, asset.moduleType, asset.imageType].every((value, i) => value === params[i]);
      const data = Object.keys(getTableColumns(systemAttachment)).map(key => Reflect.get(asset, key) ?? null);
      return { rows: match ? [data] : [] };
    } else if (sql.includes('store_name AS title')) {
      expect(params).toEqual([productOwner.activityId, productOwner.baseProductId, productOwner.ownerType, productOwner.ownerRelationId]);
      result = [{ title: '限时款', description: '活动介绍', image: observations.image }];
    } else throw Error('Unexpected callback read');
    return { rows: result as unknown as unknown[][] };
  });
  const config = { from: () => config, where: () => config, orderBy: () => config,
    limit: () => [{ menuName: 'wechat_appid', value: JSON.stringify(observations.account) }] };
  const tx = { execute: db.execute.bind(db), select: (fields?: unknown) => { expect(active).toBe(true); return fields ? config : db.select(); } };
  const container = { db: { async transaction(fn: (handle: typeof tx) => Promise<unknown>) {
    expect(active).toBe(false);
    active = true; transactions++;
    try { return await fn(tx); } finally { active = false; }
  } } } as unknown as Container;
  const env = { PUBLIC_H5_ORIGIN: origin, APP_KEY: 'synthetic', WECHAT_OFFICIAL_CALLBACK_TOKEN: token,
    WECHAT_OFFICIAL_CALLBACK_AES_KEY: key } as Env;
  const project = (input: Awaited<ReturnType<typeof envelope>>, site = origin) =>
    readSeckillQrCallbackNews(container, env, input.query, input.outer, site);
  const persisted = (event: WechatCallbackEvent) => readPersistedSeckillQrCallbackNews(container, env, event, origin);
  return { observations, records, reads, asset, transactions: () => transactions, project, persisted };
}
afterEach(() => vi.restoreAllMocks());

describe('account-bound temporary seckill QR callback article', () => {
  it.each([['SCAN','8'], ['subscribe','qrscene_8']])('reads the real issued owner and news fields for %s', async (type, scene) => {
    const f = fixture();
    const news = await f.project(await envelope({ type, scene }));
    expect(news).toEqual({ appId, recipient: 'scanner-only', ticketIssuedAt: row.issuedAt, eventType: type.toLowerCase(), eventTime: time, article: {
      title: '限时款', description: '活动介绍', image: origin + '/static/seckill.png',
      url: origin + '/pages/activity/goods_details/index?type=1&id=21&spid=8&time=09:00&status=1',
    } });
    expect(f.transactions()).toBe(1);
    expect(f.reads[0]).toContain('REPEATABLE READ, READ ONLY');
    expect(f.reads.join(' ')).not.toMatch(/FOR UPDATE|INSERT INTO|UPDATE ONLY|FROM ONLY public\."user"/);
  });
  it('rechecks the retained account, recipient, issued ticket and catalogue before queue delivery', async () => {
    const f = fixture();
    const event = { source: 'official', appId, msgType: 'event', eventType: 'scan', eventTime: time,
      fromUser: 'scanner-only', payload: { fromUser: 'scanner-only', eventKey: '8', ticket },
      replyPayload: { type: 'transfer', seckillQrScan: true } } as unknown as WechatCallbackEvent;
    const news = await f.persisted(event);
    expect(news).toEqual(await f.project(await envelope()));
    expect(news?.ticketIssuedAt).toBe(row.issuedAt);
    for (const overrides of [{ source: 'mini' }, { appId: 'wrong' }, { fromUser: 'elsewhere' }, { replyPayload: { type: 'transfer' } }]) {
      await expect(f.persisted({ ...event, ...overrides } as WechatCallbackEvent)).rejects.toThrow();
    }
    f.observations.visible = false;
    await expect(f.persisted(event)).rejects.toThrow();
  });
  it('keeps the real store identity while rendering a static cover and a signed platform R2 cover', async () => {
    const f = fixture({ ...owner, ownerType: 1, ownerRelationId: 29 }), input = await envelope();
    expect((await f.project(input))?.article.image).toBe(origin + '/static/seckill.png');
    f.observations.image = f.asset.attDir;
    const signature = createHmac('sha256', 'synthetic').update('GET\n/api/assets/43\n' + (time + 900)).digest('base64url');
    expect((await f.project(input))?.article.image).toBe(origin + '/api/assets/43?expires=' + (time + 900) + '&signature=' + signature);
    expect(f.reads.filter(q => q.includes('FROM ONLY public.system_store '))).toHaveLength(2);
    expect(f.reads.some(q => q.includes('from "system_attachment"'))).toBe(true);
  });
  it('rejects an inactive store and a ticket for another store before reading the cover', async () => {
    const f = fixture({ ...owner, ownerType: 1, ownerRelationId: 29 }), input = await envelope();
    f.observations.storeVisible = false;
    await expect(f.project(input)).rejects.toThrow('归属已变化');
    f.observations.storeVisible = true;
    f.records[0].ownerRelationId = 30;
    await expect(f.project(input)).rejects.toThrow('归属已变化');
    expect(f.reads.some(q => q.includes('store_name AS title'))).toBe(false);
  });
  it.each([
    { type: 4, relationId: 29, name: 'attachments/supplier/29/cover.png' },
    { type: 1, relationId: 30, name: 'attachments/admin/1/cover.png' },
    { moduleType: 2 },
    { imageType: 1 },
    { name: 'attachments/admin/30/cover.png' },
  ])('refuses media outside the platform catalogue for a verified store', async changes => {
    const f = fixture({ ...owner, ownerType: 1, ownerRelationId: 29 });
    Object.assign(f.asset, changes);
    f.observations.image = f.asset.attDir;
    await expect(f.project(await envelope())).rejects.toThrow('来源暂不可用');
  });
  it('distinguishes PHP false scan "0" from a subscribe with the anonymous scene', async () => {
    const f = fixture();
    Object.assign(f.records[0], { thirdId: 0, thirdType: 'seckill-21-0-09:00-1' });
    expect(await f.project(await envelope({ scene: '0' }))).toBeNull();
    expect(f.reads.some(q => q.includes('WHERE app_id='))).toBe(false);
    expect((await f.project(await envelope({ type: 'subscribe', scene: 'qrscene_0' })))?.article.url).toContain('&spid=0&');
  });
  it.each([['scan','qrscene_8'], ['subscribe','8'], ['SCAN','0008'], ['unsubscribe','qrscene_8'], ['scan','2147483648']])(
    'ignores unrelated provider scenes %s %s before registry lookup', async (type, scene) => {
      const f = fixture();
      expect(await f.project(await envelope({ type, scene }))).toBeNull();
      expect(f.reads.some(q => q.includes('WHERE app_id='))).toBe(false);
    });
  it('binds the encrypted payload to the configured account and verifies its signature before ticket lookup', async () => {
    const f = fixture(), input = await envelope();
    await expect(f.project({ ...input, query: { ...input.query, msgSignature: '0'.repeat(40) } })).rejects.toThrow('signature_invalid');
    await expect(f.project(await envelope({ account: 'other-account' }))).rejects.toThrow('app_id_mismatch');
    await expect(f.project({ ...input, outer: '<xml><Event>SCAN</Event></xml>' })).rejects.toThrow('xml_invalid');
    expect(f.reads.some(q => q.includes('WHERE app_id='))).toBe(false);
  });
  it('an issued ticket for an unknown account or another scene grants no article', async () => {
    const f = fixture();
    expect(await f.project(await envelope({ ticket: 'unknown' }))).toBeNull();
    expect(await f.project(await envelope({ scene: '9' }))).toBeNull();
    f.observations.account = 'other-account';
    expect(await f.project(await envelope({ account: 'other-account' }))).toBeNull();
    expect(f.reads.some(q => q.includes('store_name AS title'))).toBe(false);
  });
  it('honors inclusive expiry and rejects stale, future and pre-issue events', async () => {
    const f = fixture();
    expect(await f.project(await envelope({ scannedAt: time - 5 }))).toBeNull();
    expect(await f.project(await envelope({ scannedAt: time + 1 }))).toBeNull();
    vi.spyOn(Date, 'now').mockReturnValue((time + 9) * 1000);
    expect(await f.project(await envelope())).not.toBeNull();
    vi.spyOn(Date, 'now').mockReturnValue((time + 10) * 1000);
    expect(await f.project(await envelope())).toBeNull();
  });
  it('rejects ambiguous or malformed winners and protects bearer values in SQL errors', async () => {
    const f = fixture(), input = await envelope();
    f.records.push({ ...row });
    await expect(f.project(input)).rejects.toThrow('来源暂不可用');
    f.records.pop(); f.records[0].thirdType += 'changed';
    await expect(f.project(input)).rejects.toThrow('来源暂不可用');
    f.records[0] = { ...row, ttl: 12 };
    await expect(f.project(input)).rejects.toThrow('来源暂不可用');
    f.observations.ticketError = true;
    await expect(f.project(input)).rejects.toThrow(/^秒杀扫码消息来源暂不可用$/);
  });
  it.each(['&spid=77', '#fragment', '+'])('rejects display values that change the literal PHP query: %s', async time => {
    const f = fixture();
    Object.assign(f.records[0], { requestTime: time, thirdType: 'seckill-21-8-' + time + '-1' });
    await expect(f.project(await envelope())).rejects.toThrow('来源暂不可用');
  });
  it('rechecks live visibility and the source owner against the public product', async () => {
    const f = fixture(), input = await envelope();
    f.observations.visible = false;
    await expect(f.project(input)).rejects.toThrow('归属已变化');
    f.observations.visible = true; f.records[0].baseProductId++;
    await expect(f.project(input)).rejects.toThrow('归属已变化');
    expect(f.reads.some(q => q.includes('store_name AS title'))).toBe(false);
  });
  it('refuses foreign site/image or unsafe relations without publishing any reply', async () => {
    const f = fixture(), input = await envelope();
    await expect(f.project(input, 'https://other.example.test')).rejects.toThrow('来源暂不可用');
    f.observations.image = 'https://foreign.example.test/cover';
    await expect(f.project(input)).rejects.toThrow('来源暂不可用');
    f.observations.safe = false;
    await expect(f.project(input)).rejects.toThrow('来源暂不可用');
  });
});
