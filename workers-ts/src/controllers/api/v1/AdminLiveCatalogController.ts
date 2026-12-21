import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { createLiveRoom, roomInput, roomDigest } from '@/services/admin/AdminLiveRoomCreate';
import { publishLiveGoods } from '@/services/admin/AdminLiveGoodsPublish';
import { generateLiveGoods } from '@/services/admin/AdminLiveGoodsDraft';
import { changeLiveCatalog, type CatalogChange } from '@/services/admin/AdminLiveCatalog';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const invalid = () => new ValidateException('请核对直播间、商品和操作确认信息');
function integer(value: unknown, min = 1, max = 2147483647) {
  if (typeof value!=='number' || !Number.isSafeInteger(value) || value < min || value > max) throw invalid();
  return value;
}

function checkRequest(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy','no-referrer');
  if (/[?#]/.test(c.req.url) || ['x-store-id','x-tenant-id','x-merchant-id','x-supplier-id','x-admin-id',
      'content-encoding','x-method-override','x-http-method-override','x-original-method','x-http-method','range']
      .some(name=>c.req.raw.headers.has(name))) throw invalid();
}

function requestKey(c: Context<AppHonoEnv>) {
  checkRequest(c);
  const key = c.req.header('Idempotency-Key') ?? '';
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(key)) throw invalid();
  return key;
}

async function submit(c: Context<AppHonoEnv>, change: CatalogChange, target: string) {
  assertAdminConfirmation(c.req.raw,'X-Admin-Confirmed',target+':'+change.requestId);
  const actor = {id:c.get('adminId') ?? 0,authVersion:c.get('socketAuthVersion') ?? '',expiresAt:c.get('socketTokenExp') ?? 0};
  return jsonOk(c,await changeLiveCatalog(c.get('container'),c.env,actor,change));
}

export async function remove(c: Context<AppHonoEnv>) {
  const requestId = requestKey(c), raw = c.req.raw;
  if (raw.body!==null || raw.headers.has('transfer-encoding') || (raw.headers.get('content-length') ?? '0')!=='0')
    throw invalid();
  const parts = (c.req.header('X-Admin-Confirmed') ?? '').split(':');
  const id = integer(Number(c.req.param('id'))), goods_id = integer(Number(parts[2]));
  const audit_id = integer(Number(parts[3]),0), status = integer(Number(parts[4]),0,3);
  return submit(c,{operation:'delete',requestId,goods:[{id,goods_id,audit_id}],status},
    ['live-delete',id,goods_id,audit_id,status,'all-rooms'].join(':'));
}

export async function importGoods(c: Context<AppHonoEnv>) {
  const requestId = requestKey(c), body = await legacyWriteBody(c.req.raw,4096);
  const id = integer(body.id), room_id = integer(body.room_id);
  if (Object.keys(body).length!==3 || !Array.isArray(body.goods) || !body.goods.length || body.goods.length>20) throw invalid();
  const goods = body.goods.map(item=>{
    if (!item || typeof item!=='object' || Array.isArray(item) || Object.keys(item).length!==3) throw invalid();
    return {id:integer(item.id),goods_id:integer(item.goods_id),audit_id:integer(item.audit_id,0)};
  });
  if (new Set(goods.map(x=>x.id)).size!==goods.length || new Set(goods.map(x=>x.goods_id)).size!==goods.length) throw invalid();
  return submit(c,{operation:'import',requestId,id,room_id,goods},
    ['live-import',id,room_id,...goods.map(x=>[x.id,x.goods_id,x.audit_id].join('/'))].join(':'));
}

export async function create(c: Context<AppHonoEnv>) {
  checkRequest(c);
  const body = await legacyWriteBody(c.req.raw,1024);
  if (Object.keys(body).length!==1 || !Array.isArray(body.product_ids) ||
      !body.product_ids.length || body.product_ids.length>20) throw invalid();
  const ids = body.product_ids.map(value=>integer(value));
  if (new Set(ids).size!==ids.length) throw invalid();
  assertAdminConfirmation(c.req.raw,'X-Admin-Confirmed','live-draft:'+ids.join('/'));
  const actor = {id:c.get('adminId') ?? 0,authVersion:c.get('socketAuthVersion') ?? '',expiresAt:c.get('socketTokenExp') ?? 0};
  return jsonOk(c,await generateLiveGoods(c.get('container'),actor,c.env.APP_KEY,ids));
}

export async function save(c:Context<AppHonoEnv>) {
  const requestId=requestKey(c), body=await legacyWriteBody(c.req.raw,1024);
  const productId=integer(body.product_id), revision=body.revision;
  if (Object.keys(body).length!==3 || typeof revision!=='string' || !/^[a-f0-9]{64}$/.test(revision)) throw invalid();
  const raw=body.target;
  if (raw!==null && (!raw || typeof raw!=='object' || Array.isArray(raw) || Object.keys(raw).length!==4)) throw invalid();
  const fields=raw as Record<string,unknown>|null;
  const target=fields===null?null:{id:integer(fields.id),goodsId:integer(fields.goods_id),
    auditId:integer(fields.audit_id),auditStatus:integer(fields.audit_status,0,2)};
  if (target?.auditStatus===1) throw invalid();
  const scope=target?[target.id,target.goodsId,target.auditId,target.auditStatus].join('/'):'submit';
  assertAdminConfirmation(c.req.raw,'X-Admin-Confirmed',['live-save',productId,scope,revision,requestId].join(':'));
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  return jsonOk(c,await publishLiveGoods(c.get('container'),c.env,actor,{requestId,productId,revision,target}));
}

export async function createRoom(c:Context<AppHonoEnv>) {
  const requestId=requestKey(c), input=roomInput(await legacyWriteBody(c.req.raw,2048));
  assertAdminConfirmation(c.req.raw,'X-Admin-Confirmed',['live-room',roomDigest(input),requestId].join(':'));
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  return jsonOk(c,await createLiveRoom(c.get('container'),c.env,actor,input,requestId));
}
