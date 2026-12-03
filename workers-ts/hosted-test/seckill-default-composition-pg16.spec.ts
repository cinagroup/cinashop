import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import type { Container, DbClient } from '../src/lib/di';
import { composeSeckillDefaultDetail, type SeckillDefaultDetailSources } from '../src/services/activity/SeckillDefaultDetailComposition';
import { consumeSeckillVisitEvent, type SeckillVisitMessage } from '../src/services/activity/SeckillVisitEventService';
import { openHostedQrDatabase } from './qr-pg16-database';
import { hostedQrImageBucket } from './qr-image-bucket';

let container: Container;
let db: DbClient['$client'];
let designId: number;
const seconds = () => Math.floor(Date.now() / 1000);
const origin = 'https://fixture.invalid';

beforeAll(async () => {
  container = await openHostedQrDatabase();
  db = container.db.$client;
  const [design] = await db`INSERT INTO public.system_dise (template_name,type,value)
    VALUES ('product_detail',3,'{"showReply":1,"replyNum":1,"showService":[2]}') RETURNING id`;
  designId = design.id;
});
beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw Error('No external provider is permitted in this fixture.'); });
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  if (!db) return;
  try { if (designId) await db`DELETE FROM public.system_dise WHERE id=${designId}`; }
  finally { await db.end({ timeout: 5 }); }
});

const observed = (value: unknown) => ({ exists: true, value: JSON.stringify(value) });

async function fixture() {
  const now = seconds();
  const password = 'fixture-pwd';
  const appId = 'fixture-' + randomUUID();
  const [member] = await db`INSERT INTO public."user" (pwd,is_money_level,overdue_time)
    VALUES (${password},1,${now+600}) RETURNING uid`;
  const uid = member.uid as number;
  const [guarantee] = await db`INSERT INTO public.store_product_ensure (name,image,"desc")
    VALUES ('配送保障','/static/guarantee.png','实际保障数据') RETURNING id`;
  const [label] = await db`INSERT INTO public.store_product_label (label_name,icon)
    VALUES ('活动标签','/static/label.png') RETURNING id`;
  const [product] = await db`INSERT INTO public.store_product (store_name,is_vip,is_verify,sales,ficti)
    VALUES ('基础商品',1,1,2,3) RETURNING id`;
  const productId = product.id as number;
  const [activity] = await db`INSERT INTO public.store_seckill
    (id,product_id,store_name,info,image,images,is_show,is_del,status,quota,quota_show,ensure_id,store_label_id,specs,delivery_type)
    VALUES (1000000+nextval(pg_get_serial_sequence('public.store_seckill','id')),${productId},
      '秒杀商品','秒杀说明','/static/seckill.png','["/static/gallery.png"]',1,0,1,7,10,
      ${String(guarantee.id)},${String(label.id)},'[{"name":"材质","value":"铜","sort":1}]','1,2') RETURNING id`;
  const activityId = activity.id as number;
  await db`INSERT INTO public.store_product_description (product_id,type,description)
    VALUES (${activityId},1,'<p>实际秒杀正文</p>')`;
  await db`INSERT INTO public.store_product_attr (product_id,type,attr_name,attr_values)
    VALUES (${activityId},1,'颜色','红,蓝')`;
  await db`INSERT INTO public.store_product_attr_value
    (product_id,type,suk,"unique",stock,price,vip_price,quota,quota_show,image,bar_code,cost,settle_price)
    VALUES (${productId},0,'红','basesku1',9,15,0,0,0,'','',0,0),
           (${activityId},1,'红','eventsku',7,6,3.25,7,10,'/static/sku.png','PRIVATE_BAR',99,98)`;
  await db`INSERT INTO public.user_relation (uid,relation_id,type,category)
    VALUES (${uid},${productId},'collect','product')`;
  await db`INSERT INTO public.store_order (order_id,"unique",uid,type,pid,activity_id,paid,total_num)
    VALUES (${'compose-paid-'+uid},${'compose-paid-'+uid},${uid},1,0,${activityId},1,3),
           (${'compose-open-'+uid},${'compose-open-'+uid},${uid},1,-1,${activityId},0,2),
           (${'compose-child-'+uid},${'compose-child-'+uid},${uid},1,1,${activityId},1,99)`;
  await db`INSERT INTO public.store_product_reply
    (product_id,uid,"unique",nickname,comment,product_score,service_score,delivery_score,status,is_del,add_time)
    VALUES (${productId},${uid},'reply-one','公开顾客','真实推荐评价',5,5,5,1,0,${now-60}),
           (${productId},${uid},'reply-two','隐藏顾客','MODERATED_PRIVATE',5,5,5,0,0,${now})`;
  await db`INSERT INTO public.member_right (right_type,status,sort) VALUES ('vip_price',1,100)`;
  // Only these two credential values are consumed by the real cached QR publisher.
  // The values, provider ticket and every effective legacy observation are synthetic.
  await db`DELETE FROM public.system_config WHERE menu_name IN ('wechat_appid','wechat_appsecret')`;
  await db`INSERT INTO public.system_config (menu_name,value) VALUES
     ('wechat_appid',${JSON.stringify(appId)}),('wechat_appsecret','"fixture-secret"')`;
  const ticket = randomUUID();
  const code = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=' + ticket;
  const thirdType = 'seckill-' + activityId + '-' + uid + '-8-1';
  await db`INSERT INTO public.seckill_default_qr_ticket_v1 (app_id,third_type,third_id,activity_id,base_product_id,
      owner_type,owner_relation_id,request_time,request_status,ticket,qrcode_url,display_url,provider_ttl,issued_at,created_at)
    VALUES (${appId},${thirdType},${uid},${activityId},${productId},0,0,'8','1',${ticket},
      'https://weixin.qq.com/q/fixture',${code},1200,${now-1},${now-1})`;

  const messages: SeckillVisitMessage[] = [];
  let sentBeforeCompletion = false;
  const env = { APP_KEY: 'fixture-key', PUBLIC_H5_ORIGIN: origin, ORDER_QUEUE: {
    send: async (message: SeckillVisitMessage) => {
      const [persisted] = await db`SELECT state,uid,activity_id,base_product_id FROM public.seckill_visit_event_v1
        WHERE event_id=${message.eventId}::uuid`;
      expect(persisted).toEqual({ state: 'pending', uid, activity_id: activityId, base_product_id: productId });
      sentBeforeCompletion = true;
      messages.push(message);
    },
  } } as unknown as Env;
  const sources: SeckillDefaultDetailSources = {
    async read(tx, owner, actualUid) {
      expect(owner).toEqual({ activityId, baseProductId: productId, ownerType: 0, ownerRelationId: 0 });
      expect(actualUid).toBe(uid);
      const [mode] = await tx.execute<{ isolation: string; mode: string }>(sql`SELECT current_setting('transaction_isolation') AS isolation,
        current_setting('transaction_read_only') AS mode`);
      expect(mode).toEqual({ isolation: 'repeatable read', mode: 'on' });
      return {
        configFrame: {
          site_name: observed('隔离商城'), site_url: observed(origin), share_qrcode: observed(1),
          routine_contact_type: observed('2'), store_self_mention: observed(0), store_func_status: observed(1),
          product_poster_title: observed('海报标题'),
        },
        deliveryConfig: { storeFuncStatus: 0, storeSelfMention: 0 },
        replyConfig: { memberCardTruthy: true, memberLevelTruthy: false },
        vip: { config: { memberCardStatus: 1, svipPriceStatus: 1 }, right: { kind: 'fresh-active-right-list' } },
        thumbnail: { config: { imageThumbStatus: 0 } },
      };
    },
    async officialAccountId() { return appId; },
    async imageSiteOrigin() { throw Error('Unexpected image publisher in this fixture.'); },
  };
  const input = { id: activityId, now: new Date(now*1000),
    actor: { uid, authVersion: createHash('md5').update(password).digest('hex'), expiresAt: now+600 },
    request: { filtered: { time_id: 0, time: '8', status: '1' }, formType: 'wechat', trustedTransportSsl: true },
  };
  return { uid, activityId, productId, code, sources, input, env, messages, committedBeforeSend: () => sentBeforeCompletion };
}

describe.sequential('complete seckill candidate composition on PostgreSQL 16', () => {
  it('renders all thirteen fields from the same real snapshot, reuses the ticket and records a visit', async () => {
    const f = await fixture();
    const response = await composeSeckillDefaultDetail(container, f.env, f.input, f.sources);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const raw = await response.text();
    const wire = JSON.parse(raw);
    expect(Object.keys(wire.data)).toEqual(['buy_num','storeInfo','reply','replyChance','replyCount','productAttr','productValue',
      'routine_contact_type','store_func_status','store_self_mention','site_name','share_qrcode','product_poster_title']);
    expect(wire).toMatchObject({ status: 200, data: {
      buy_num: 5, storeInfo: { id: f.activityId, product_id: f.productId, uid: f.uid, userCollect: true, stock: 7,
        percent: 30, total: 5, delivery_type: ['1'], code_base: f.code, image_base: '/static/seckill.png',
        small_image: '/static/seckill.png', description: '<p>实际秒杀正文</p>',
        ensure: [{ name: '配送保障' }], store_label: [{ label_name: '活动标签' }], specs: [{ name: '材质', value: '铜' }] },
      productAttr: [{ attr_name: '颜色', attr_values: ['红'] }],
      productValue: { 红: { stock: 7, product_stock: 9, product_price: '15.00', price: '6.00', vip_price: '3.25',
        small_image: '/static/sku.png' } },
      reply: [{ comment: '真实推荐评价', vip_status: 1 }], replyChance: '100', replyCount: 1,
      routine_contact_type: '2', store_func_status: 1, store_self_mention: 0, site_name: '隔离商城', share_qrcode: 1,
      product_poster_title: '海报标题',
    } });
    expect(raw).not.toMatch(/PRIVATE_BAR|MODERATED_PRIVATE|"cost"|"settle_price"/u);
    expect(f.committedBeforeSend()).toBe(true);
    expect(f.messages).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
    expect(await consumeSeckillVisitEvent(container, f.messages[0])).toMatchObject({ outcome: 'processed', result: 'inserted' });
    expect(await consumeSeckillVisitEvent(container, f.messages[0])).toMatchObject({ outcome: 'already_processed' });
    expect(await db`SELECT uid,product_id,visit_num FROM public.store_product_log
      WHERE uid=${f.uid} AND product_id=${f.productId}`).toEqual([{ uid: f.uid, product_id: f.productId, visit_num: 1 }]);
  });

  it('selects the website image branch and returns its actual signed attachment before queuing the visit', async () => {
    const f = await fixture(), storage = hostedQrImageBucket();
    const env = { ...f.env, ASSETS_BUCKET: storage.bucket };
    const input = { ...f.input, request: { ...f.input.request, formType: 'h5' } };
    const sources: SeckillDefaultDetailSources = { ...f.sources,
      async officialAccountId() { throw Error('Unexpected temporary ticket in website branch.'); },
      async imageSiteOrigin() { return 'http://fixture.invalid/'; },
    };
    const response = await composeSeckillDefaultDetail(container,env,input,sources);
    const wire = await response.json<{ data: { storeInfo: { code_base: string }; share_qrcode: number } }>();
    expect(wire.data.share_qrcode).toBe(1);
    const [row] = await db`SELECT attachment_id,object_key,winner_uid,destination FROM public.seckill_default_qr_image_v1
      WHERE activity_id=${f.activityId}`;
    expect(row).toMatchObject({ winner_uid:f.uid, destination:origin+'/pages/activity/goods_seckill_details/index?id='+
      f.activityId+'&spid='+f.uid+'&time=8&status=1' });
    expect(new URL(wire.data.storeInfo.code_base,origin).pathname).toBe('/api/assets/'+row.attachment_id);
    expect(storage.objects.has(row.object_key)).toBe(true);
    expect(f.messages).toHaveLength(1);
    expect(f.committedBeforeSend()).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('withholds a visit on live identity mismatch and on unavailable data observations', async () => {
    const f = await fixture();
    await db`UPDATE public."user" SET pwd='changed' WHERE uid=${f.uid}`;
    await expect(composeSeckillDefaultDetail(container, f.env, f.input, f.sources)).rejects.toThrow();
    await db`UPDATE public."user" SET pwd='fixture-pwd' WHERE uid=${f.uid}`;
    const invalidSources: SeckillDefaultDetailSources = { ...f.sources, async read() { throw Error('Fixture source is unavailable.'); } };
    await expect(composeSeckillDefaultDetail(container, f.env, f.input, invalidSources)).rejects.toThrow('Fixture source is unavailable.');
    expect(await db`SELECT event_id FROM public.seckill_visit_event_v1 WHERE uid=${f.uid} AND activity_id=${f.activityId}`).toEqual([]);
    expect(f.messages).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});
