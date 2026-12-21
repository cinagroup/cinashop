import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { withTx } from '@/lib/di';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { readLegacySmsCatalog } from '@/services/notification/LegacySmsCatalog';
import { invalid, money, positive, smsPayment, uuid } from '@/services/notification/LegacySmsPay';
import { ApiErrorCode, AuthException, HttpApiException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

async function fields(request:Request, names:string[]) {
  let body:Record<string,unknown>;
  if (/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/iu.test(request.headers.get('content-type') ?? '')) {
    if (request.headers.has('content-encoding')) throw invalid();
    const raw = await readBoundedUtf8Text(request,1024);
    if (raw.startsWith('?') || raw.split('&').length!==names.length) throw invalid();
    try { decodeURIComponent(raw); } catch { throw invalid(); }
    body = Object.fromEntries(new URLSearchParams(raw));
  } else body = await legacyWriteBody(request,1024);
  if (Object.keys(body).length!==names.length || names.some(name=>!Object.hasOwn(body,name))) throw invalid();
  return body;
}

const grant = 'sms_pay_code.manage';
function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 && (live.legacyRuleIds.length ||
    ![grant,'sms_price.view','sms_account.view','notification.manage'].every(key=>live.keys.has(key)))))
    throw new AuthException('无权申请短信套餐支付码',ApiErrorCode.ERR_AUTH);
}

export async function issue(c:Context<AppHonoEnv>) {
  c.header('Referrer-Policy','no-referrer');
  const request = c.req.raw, headers = request.headers, container = c.get('container');
  const actor = {id:c.get('adminId') ?? 0,authVersion:c.get('socketAuthVersion') ?? '',expiresAt:c.get('socketTokenExp') ?? 0};
  const id = headers.get('idempotency-key'), mode = headers.get('x-sms-receipt') ?? 'issue';
  if (!id || !uuid.test(id) || !['issue','read'].includes(mode) || ['x-supplier-id','x-tenant-id','x-store-id','x-merchant-id',
    'x-admin-id','x-user-id','x-division-id','x-method-override','x-http-method','x-http-method-override','x-original-method',
    'range','if-none-match','if-modified-since'].some(name=>headers.has(name))) throw invalid();
  const input = await fields(request,['mealId','price','payType']);
  const mealId = positive(input.mealId), num = positive(headers.get('x-sms-price-number'));
  const page = positive(headers.get('x-sms-price-page') ?? '1'), price = input.price;
  if (page>5001 || input.payType!=='weixin' || typeof price!=='string') throw invalid();
  money(price);
  assertAdminConfirmation(request,'X-Admin-Confirmed',['sms-meal',mode,page,mealId,num,price,'weixin',id].join(':'));
  const service = smsPayment(c.env);
  const initial = await adminReadSnapshot(container,async ({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,grant));
    const revision = await service.check(db);
    const purchase = service.purchase({actor:actor.id,id,revision,price,num},{mealId,page});
    const state = mode==='read' ? await purchase.read(db) : null;
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {purchase,state};
  }).catch(adminAuthorityWriteError);
  const reply = {request_id:id,price,number:num};
  if (initial.state) return jsonOk(c,{...reply,state:initial.state});

  const {purchase} = initial;
  const catalog = await readLegacySmsCatalog(c.env,{kind:'price',page,limit:20,owned:''});
  const row = catalog.data.find(item=>item.id===mealId);
  if (!row || !('num' in row) || row.num!==num || row.price!==price)
    throw new HttpApiException('短信套餐已变化，请重新查询',409,409);
  const journal = (result?:Awaited<ReturnType<typeof purchase.requestCode>>) =>
    withAdminAuthorityWriteTx(container,actor,grant,async (db,live)=>{
      authorize(live);
      await purchase.journal(db,result);
      await assertAdminLegacyProductReadDeadline(db,actor);
    });
  await journal();
  const code = await purchase.requestCode();
  await journal(code);
  return jsonOk(c,{...reply,state:'issued',code_url:code.code_url,invalid:code.invalid,display_until:code.display_until});
}

export async function notifySmsMeal(c:Context<AppHonoEnv>) {
  c.header('Cache-Control','no-store');
  c.header('Referrer-Policy','no-referrer');
  const body = await fields(c.req.raw,['order_id','status','price','num','pay_time','attach']);
  const record = smsPayment(c.env).notification(new URL(c.req.url),body);
  await withTx(c.get('container'),record);
  return jsonOk(c,{});
}
