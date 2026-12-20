import { createHash, createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { systemLog, systemConfig as config, systemConfigTab as tab } from '@/models/schema';
import { collectionSaveInput } from '../../../../../view/common/productCollectionSave';
import { AdminLegacyProductSaveService } from '@/services/admin/AdminLegacyProductSaveService';
import { OrderOutboxService } from '@/services/order/OrderOutboxService';
import { crawlSummary } from '../../../../../view/common/productCrawl';
import { collectionIntent } from '../../../../../view/common/productCollection';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { collectionCredentials, onePassCollector } from '@/services/admin/AdminProductCollectionProvider';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, loadAdminAuthorityLiveActor,
  withAdminAuthorityWriteTx, type AdminAuthorityLiveActor, type AdminAuthorityActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiException, ApiErrorCode, AuthException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const selector = 'system_product_copy_type';
const key = 'copy_product_apikey';
const unavailable = () => new ServiceUnavailableException('商品采集配置不可用');

// Tab 41 and its two keys come from the legacy installation metadata.
// This describes the selected source, not provider authentication or quota.
async function selection(db: DbClient) {
  const tabs = await db.select({ id: tab.id, status: tab.status }).from(tab)
    .where(and(eq(tab.engTitle, 'copy_product'), eq(tab.isStore, 0))).limit(2);
  if (tabs.length !== 1 || tabs[0].id !== 41 || tabs[0].status !== 1) throw unavailable();
  const rows = await db.select({
    name: config.menuName, tab: config.configTabId, type: config.type,
    choice: sql<string | null>`case when ${config.menuName} = ${selector} then ${config.value} end`,
  }).from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, [selector, key]))).limit(3);
  const mode = rows.find(row => row.name === selector), api = rows.find(row => row.name === key);
  if (!mode || mode.type !== 'radio' || rows.length !== (api ? 2 : 1) || rows.some(row => row.tab !== 41)
    || (api && api.type !== 'text')) throw unavailable();
  const value = normalizeConfigScalar(mode.choice ?? undefined);
  if (value === '1') return { system_product_copy_type: 1, provider: '一号通', api_key_configured: null };
  if (value !== '2') throw unavailable();
  // Never select the legacy API key into the Worker, including for administrators.
  const [presence] = await db.select({ present: sql<boolean>`
    CASE WHEN pg_input_is_valid(${config.value}, 'jsonb') THEN
      jsonb_typeof(${config.value}::jsonb) = 'string' AND
      (${config.value}::jsonb #>> '{}') ~ '^[^[:space:][:cntrl:]]+$' AND (${config.value}::jsonb #>> '{}') <> '0'
    ELSE ${config.value} ~ '^[A-Za-z0-9._-]+$' AND ${config.value} <> '0' END` })
    .from(config).where(and(eq(config.menuName, key), eq(config.isStore, 0), eq(config.configTabId, 41))).limit(1);
  return { system_product_copy_type: 2, provider: '99Api', api_key_configured: presence?.present === true };
}

export async function read(c: Context<AppHonoEnv>) {
  if (/[?#]/u.test(c.req.url) || ['x-store-id', 'x-tenant-id', 'x-merchant-id', 'x-supplier-id',
    'x-admin-id', 'x-method-override', 'x-http-method-override', 'x-original-method'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('商品采集配置不接受附加参数');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const result = await adminReadSnapshot(c.get('container'), async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'product_copy_config.view');
    if (live.divisionId !== 0 || (live.level !== 0 && !['product.manage', 'config.view'].every(k => hasAdminPermission(live.keys, k))))
      throw new AuthException('无权查看商品采集配置', ApiErrorCode.ERR_AUTH);
    const data = await selection(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return data;
  }).catch(adminAuthorityWriteError);
  return jsonOk(c, result);
}

const grant = 'product_collect.manage';
const conflict = () => new ApiException('采集请求已使用或配置已变化，请核对采集记录',409);

async function authorize(db: DbClient, live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant) || !live.keys.has('product_copy_config.view')
    || !['product.manage','config.view'].every(key => hasAdminPermission(live.keys,key)))))
    throw new AuthException('无权使用平台商品采集额度',ApiErrorCode.ERR_AUTH);
  if ((await selection(db)).system_product_copy_type !== 1) throw unavailable();
  const [version] = await db.select({ id:config.id, revision:sql<string>`${config}.xmin::text`,
    tabRevision:sql<string>`${tab}.xmin::text` }).from(config).innerJoin(tab,eq(tab.id,config.configTabId))
    .where(and(eq(config.menuName,selector),eq(config.isStore,0)));
  if (!version) throw unavailable();
  return JSON.stringify(version);
}

function previewAction(key:string, actor:AdminAuthorityActor, requestId:string, fingerprint:string, product:unknown) {
  const signature = createHmac('sha256',key).update('cinashop.product-collection.preview.v1\0')
    .update(JSON.stringify([actor.id,actor.authVersion,actor.expiresAt,requestId,fingerprint,product])).digest('hex');
  return 'received:' + fingerprint + ':' + signature;
}

function checkHeaders(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy','no-referrer');
  const headers = c.req.raw.headers;
  const origin = new URL(c.req.url).origin;
  if (/[?#]/u.test(c.req.url) || (headers.get('origin') ?? origin) !== origin
    || ['x-tenant-id','x-admin-id','x-store-id','x-merchant-id','x-supplier-id','x-http-method-override','x-original-method',
    'x-method-override','x-http-method','purpose','sec-purpose'].some(h => headers.has(h))
    || (headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin') throw new ValidateException('不允许指定采集身份或来源');
}
async function fetchPreview(c: Context<AppHonoEnv>, page: string) {
  checkHeaders(c);
  const body = await legacyWriteBody(c.req.raw,2048);
  let intent: ReturnType<typeof collectionIntent>;
  try { intent = collectionIntent(body); }
  catch { throw new ValidateException('请使用受支持的商品详情链接，并确认采集权限和额度'); }
  const { url, request_id } = intent;
  const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '', expiresAt:c.get('socketTokenExp') ?? 0 };
  const container = c.get('container');
  const path = '/product/copy/request/' + request_id;
  const journal = (db: DbClient) => db.select().from(systemLog).where(and(eq(systemLog.type,'product_collect'),
    eq(systemLog.path,path),eq(systemLog.adminId,actor.id))).limit(3);
  const version = await adminReadSnapshot(container,async ({db}) => {
    const stamp = await authorize(db,await loadAdminAuthorityReadActor(db,actor,grant));
    if ((await journal(db)).length) throw conflict();
    await assertAdminLegacyProductReadDeadline(db,actor);
    return stamp;
  }).catch(adminAuthorityWriteError);
  const lookup = await onePassCollector(collectionCredentials(c.env));
  const fingerprint = createHash('sha256').update(JSON.stringify([url,version])).digest('hex');
  // Commit a durable claim before the quota-consuming call. An ambiguous
  // outcome must never cause the same request to be dispatched twice.
  const log = (state:'claimed'|'received'|'unknown', preview?:unknown) =>
    withAdminAuthorityWriteTx(container,actor,grant,async (db,live) => {
      await db.execute(sql`select pg_advisory_xact_lock(hashtext(${path}))`);
      await db.execute(sql`LOCK TABLE system_config_tab, system_config IN SHARE MODE NOWAIT`);
      if (await authorize(db,live) !== version) throw conflict();
      const entries = await journal(db);
      const claiming = state === 'claimed';
      if (claiming ? entries.length > 0 : entries.length !== 1 || entries[0].action !== 'claimed:' + fingerprint) throw conflict();
      const action = state === 'received' ? previewAction(c.env.APP_KEY,actor,request_id,fingerprint,preview) : state + ':' + fingerprint;
      await recordLegacyMutation(db,{ adminId:actor.id, path, page, type:'product_collect', method:'POST', action });
      const saved = await journal(db);
      if (saved.length !== entries.length + 1 || !saved.some(row => row.action === action) ||
        !saved.some(row => row.action === 'claimed:' + fingerprint)) throw conflict();
      if (await authorize(db,await loadAdminAuthorityLiveActor(db,actor,grant)) !== version) throw conflict();
      await assertAdminLegacyProductReadDeadline(db,actor);
    });
  await log('claimed');
  const product = await lookup(url).catch(async error => {
    await log('unknown');
    throw error;
  });
  await log('received',product);
  return { request_id, url, product };
}

export async function collect(c: Context<AppHonoEnv>) {
  return jsonOk(c, await fetchPreview(c, '商品采集'));
}

export async function crawl(c: Context<AppHonoEnv>) {
  const preview = await fetchPreview(c, '获取采集商品数据');
  return jsonOk(c, { ...preview, summary: crawlSummary(preview.url, preview.product) });
}

const saveGrant = 'product_collect_save.manage';
type SaveInput = ReturnType<typeof collectionSaveInput>;

function draft(input:SaveInput) {
  const { product, cate_id, slider_image } = input;
  const { store_name, store_info, keyword, unit_name, items } = product;
  const variants = product.variants.length ? product.variants : [{ ...product, options:[], bar_code:'' }];
  const attrs = variants.map((sku,i) => ({
    detail:Object.fromEntries(items.map((item,j) => [item.value,sku.options[j]])),
    price:sku.price, cost:sku.cost ?? '0.00', ot_price:sku.ot_price ?? '0.00', stock:sku.stock ?? 0,
    bar_code:sku.bar_code, pic:input.sku_images?.[i] ?? slider_image[0], code:input.sku_codes?.[i] ?? '',
  }));
  return { store_name, store_info, keyword, unit_name, items, attrs, cate_id, slider_image,
    soure_link:input.url, type:1, is_show:0, product_type:0, supplier_id:0, spec_type:items.length ? 1 : 0,
    code:input.code ?? '', delivery_type:['1'], freight:1, description:'<p>' + (store_info || store_name).replaceAll('&','&amp;') + '</p>' };
}

export async function save(c: Context<AppHonoEnv>) {
  checkHeaders(c);
  const body = await legacyWriteBody(c.req.raw,512 * 1024);
  let input: SaveInput;
  try { input = collectionSaveInput(body); }
  catch { throw new ValidateException('请提交原始采集预览和有效的平台分类、素材'); }
  const { request_id, url, product } = input;
  const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '', expiresAt:c.get('socketTokenExp') ?? 0 };
  const path = '/product/copy/request/' + request_id;
  const receipt = (id:number) => id + ':' + createHmac('sha256',c.env.APP_KEY).update('cinashop.product-collection.save.v1\0')
    .update(JSON.stringify([actor.id,id,input])).digest('hex');
  async function check(db:DbClient) {
    const live = await loadAdminAuthorityLiveActor(db,actor,saveGrant);
    if (live.level !== 0 && !live.keys.has(saveGrant)) throw new AuthException('无权保存采集商品',ApiErrorCode.ERR_AUTH);
    const version = await authorize(db,live);
    const fingerprint = createHash('sha256').update(JSON.stringify([url,version])).digest('hex');
    const rows = await db.select().from(systemLog).where(and(eq(systemLog.adminId,actor.id),eq(systemLog.path,path),
      inArray(systemLog.type,['product_collect','product_collect_save']))).orderBy(systemLog.id).limit(4);
    const [claim,preview,saved] = rows;
    if (rows.length > 3 || rows.some(row => row.storeId || row.merchantId || row.method !== 'POST')
      || claim?.type !== 'product_collect' || claim.action !== 'claimed:' + fingerprint
      || preview?.type !== 'product_collect' || preview.action !== previewAction(c.env.APP_KEY,actor,request_id,fingerprint,product))
      throw conflict();
    await assertAdminLegacyProductReadDeadline(db,actor);
    if (!saved) return null;
    const id = Number(saved.action.split(':')[0]);
    if (saved.type !== 'product_collect_save' || !Number.isInteger(id) || id < 1 || id > 2147483647 || saved.action !== receipt(id))
      throw conflict();
    return id;
  }
  const container = c.get('container');
  const service = new AdminLegacyProductSaveService(container,{ async dispatch(outboxId) {
    await new OrderOutboxService(container,c.env).dispatchPending(1,outboxId);
  } },c.env.APP_KEY);
  const result = await service.save(0,draft(input),actor,{ collection:{
    async admit(tx) {
      await tx.execute(sql`LOCK TABLE system_config_tab, system_config IN SHARE MODE NOWAIT`);
      await tx.execute(sql`LOCK TABLE ONLY system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      return check(tx);
    },
    async complete(tx,id) {
      await recordLegacyMutation(tx,{ adminId:actor.id,path,method:'POST',page:'保存采集商品',type:'product_collect_save',action:receipt(id) });
      if (await check(tx) !== id) throw conflict();
    },
  } });
  return jsonOk(c,{ request_id,id:result.id,replayed:result.outboxId === null });
}
