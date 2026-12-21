import { afterEach, expect, it, vi } from 'vitest';
import { onRequest } from '../../view/admin-ts/functions/adminapi/[[path]]';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { adminapiRoutes } from '@/routes/adminapi';

const site = 'https://admin.example', worker = 'https://api.example';
const id = '00000000-0000-4000-8000-000000000001';
const confirmation = 'clear-system-cache:'+id;
const auth = 'Bearer test.payload.signature';
const headers = {
  'Authori-zation':auth,Origin:site,Referer:site+'/settings?private=1',
  'Sec-Fetch-Site':'same-origin','Sec-Fetch-Dest':'empty',
};
function proxy(path:string,method='GET',overrides:Record<string,string>={},target=worker) {
  const request = new Request(site+'/adminapi'+path,{method,headers:{...headers,...overrides},
    body:method==='POST'||method==='PUT'?'{"item":2}':undefined});
  return onRequest({request,env:{WORKERS_API:target}} as Parameters<typeof onRequest>[0]);
}
afterEach(()=>vi.restoreAllMocks());

const routes = [
  'POST /system/timer/save','POST /system/timer/update/11',
  'GET /system/timer/set_show/11/0',
  'POST /system/hot_product_stock',
  'POST /order/open/refund/7',
  'GET /marketing/point_record', 'POST /marketing/point_record/remark/7',
  'GET /app/wechat/kefu', 'GET /app/wechat/kefu/login/7', 'GET /supplier/supplier/login/7', 'GET /store/store/login/7', 'GET /app/wechat/kefu/record/7', 'GET /app/wechat/kefu/chat_list',
  'GET /setting/system_out/info/7', 'PUT /setting/system_out/set_up/7', 'POST /setting/system_out/text_out_url',
  'GET /setting/config/storage/save_type/1','GET /setting/config/storage/form/2','POST /setting/config/storage/config',
  'PUT /setting/config/storage/synch/2','PUT /setting/config/storage/synch/3','PUT /setting/config/storage/synch/4',
  'GET /setting/config/storage/create/2', 'POST /setting/config/storage/4',
  'POST /order/pay_offline/100', 'POST /supplier/order/pay_offline/107',
  'GET /export/memberCard/87','POST /user/member_batch/save/0',
  'POST /login/secure','POST /verify','POST /mobile_login','POST /reset_pwd',
  'POST /is_captcha','GET /ajcaptcha','GET /captcha_pro','POST /ajcheck',
  'GET /setting/city/add/0','GET /setting/city/8/edit','POST /setting/city/save','DELETE /setting/city/del/8',
  'POST /setting/config/upload','GET /setting/config/storage/domain/4','POST /setting/config/storage/domain/4',
  'GET /setting/config/storage','PUT /setting/config/storage/status/42',
  'DELETE /setting/config/storage/1','GET /work/channel/code','POST /work/channel/code','GET /work/group_template_chat','POST /work/group_template_chat','POST /work/group_template/sendMessage','GET /work/group_template/1','GET /work/group_template_chat/1','DELETE /work/group_template_chat/1','PUT /system/backup/backup','POST /system/backup/import','PUT /system/backup/optimize','PUT /system/backup/repair','DELETE /system/backup/del_file','GET /backup/download','GET /system/backup/file_list','GET /system/backup','GET /system/backup/read',
  'GET /agent/promoter/mode/1','GET /agent/promoter/mode/2','GET /agent/promoter/mode/3',
  'GET /download','GET /r','GET /system/file','GET /setting/group/create','POST /setting/group','DELETE /setting/group/3',
  'GET /notify/sms/logout','POST /notify/sms/config','POST /notify/sms/register','POST /serve/login','POST /serve/register',
  'POST /app/wechat/push',
  'POST /serve/modify','POST /serve/update_phone',
  'GET /notify/sms/public_temp','GET /notify/sms/price',
  'GET /notify/sms/is_login','GET /notify/sms/data','GET /notify/sms/number','GET /serve/sms/temps','GET /serve/sms/apply_record',
  'POST /serve/captcha','POST /serve/checkCode','POST /notify/sms/captcha',
  'POST /notify/sms/temp','POST /serve/sms/apply','GET /serve/sms/open','PUT /serve/sms/sign',
  'GET /notify/sms/temp','POST /product/copy','POST /product/crawl','POST /product/crawl/save','GET /product/product/get_temp_keys',
  'GET /serve/sms_config/edit_basics','POST /serve/sms_config/save_basics',
  'GET /user/user_level/task/1',
  'PUT /user/user_level/set_task/1',
  'PUT /user/user_level/set_task_show/1/1',
  'PUT /user/user_level/set_task_must/1/1',
  'GET /user/user_level/create_task',
  'POST /user/user_level/save_task',
  'DELETE /user/user_level/delete_task/1',
  'GET /finance/extract/1/edit','PUT /finance/extract/1',
  'GET /finance/recharge/1/refund_edit','PUT /finance/recharge/1','DELETE /finance/recharge/1','GET /app/wechat/code_reply/12','GET /app/routine/info','POST /app/routine/download',
  'DELETE /live/goods/del/11','POST /live/room/add_goods','POST /live/goods/create','POST /live/goods/add','POST /live/room/add',
  'GET /live/goods/audit/11','GET /live/goods/resestAudit/11',
  'GET /user/user/syncUsers','GET /app/routine/syncSubscribe','GET /app/wechat/syncSubscribe','POST /serve/opn_express','GET /serve/open','GET /supplier/order/scan_list','GET /supplier/order/offline_scan','GET /serve/meal_list','POST /serve/pay_meal','POST /notify/sms/pay_code','GET /serve/info','GET /serve/dump_open','GET /serve/record','GET /serve/export_all','GET /serve/export_temp',
  'GET /queue/again/do_queue/11/7','GET /queue/again/do_queue/11/8','GET /queue/stop/wrong_queue/11','GET /queue/again/do_queue/11/9','GET /queue/again/do_queue/11/10',
  'GET /queue/del/wrong_queue/11/10','GET /system/timer/del/11','DELETE /user/user/11','DELETE /product/product/thorough/11','POST /order/delivery_order/cancel/11','GET /order/delivery_order/cancelForm/11','DELETE /order/delivery_order/11','POST /order/shipment_cancel_order/11','POST /system/replace_site_url','GET /system/refresh_cache/log','GET /system/refresh_cache/cache','GET /setting/city/clean_cache','POST /product/import_erp_product','POST /product/product/import_card/file','GET /product/product/import_card',
];

it.each(routes)('forwards one exact request to the mounted handler for %s',async route=>{
  const [method,path] = route.split(' ');
  const mounted = adminapiRoutes.routes.filter(row=>row.method===method
    && row.path.replace(/:\w+/g,':id')===path.replace(/\/\d+(?=\/|$)/g,'/:id'));
  expect(mounted.length).toBeGreaterThan(0);
  const result = new Response('denied',{status:409,headers:{'Cache-Control':'no-store'}});
  const upstream = vi.spyOn(globalThis,'fetch').mockImplementation(async (input,options)=>{
    expect(String(input)).toBe(worker+'/adminapi'+path+'?q=%26&q=2');
    expect(options?.method).toBe(method);
    expect(options?.redirect).toBe('manual');
    const sent = new Headers(options?.headers);
    expect(sent.get('Authori-zation')).toBe(auth);
    expect(sent.get('Origin')).toBe(worker);
    expect(sent.get('Referer')).toBe(worker+'/');
    if(method==='POST'||method==='PUT') expect(await new Response(options?.body).text()).toBe('{"item":2}');
    return result;
  });
  expect(await proxy(path+'?q=%26&q=2',method)).toBe(result);
  expect(upstream).toHaveBeenCalledOnce();
});

it('preserves both operator confirmation headers and enforces the Worker same-origin guard',async()=>{
  const path = '/system/refresh_cache/cache';
  vi.spyOn(globalThis,'fetch').mockImplementation(async(input,options)=>{
    const request = new Request(String(input),options);
    expect(request.headers.get('Idempotency-Key')).toBe(id);
    assertConfirmedGet(request,'X-Admin-Confirmed',()=>confirmation);
    return new Response(null,{status:204});
  });
  expect((await proxy(path,'GET',{'X-Admin-Confirmed':confirmation,'Idempotency-Key':id})).status).toBe(204);
});

it('never converts foreign or ambiguous browser headers into a same-origin operation',async()=>{
  const upstream = vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('network forbidden'));
  for (const [key,value] of [['Origin','null'],['Origin',site+'.invalid'],['Referer','bad'],
    ['Referer','https://elsewhere.example/'],['Referer','https://a@admin.example/'],['Sec-Fetch-Site','cross-site']]) {
    const response = await proxy('/app/routine/download','POST',{[key]:value});
    expect(response.status).toBe(403);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  }
  for (const target of [site,'http://api.example',worker+'/wrong','https://a@api.example'])
    expect((await proxy('/app/routine/info','GET',{},target)).status).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
});

it.each(['GET /order/delivery_order/cancel/11','POST /order/delivery_order/cancel/01','PUT /order/delivery_order/cancel/11','GET /system/timer/save','POST /system/timer/update/01','PUT /system/timer/update/3',
  'GET /system/timer/set_show/03/0','GET /system/timer/set_show/3/2','POST /system/timer/set_show/3/0',
  'POST /user/user/syncUsers','GET /user/user/syncUsers/extra','GET /product/crawl','POST /product/crawl/extra','PUT /setting/system_out/set_up/07','GET /setting/system_out/text_out_url','POST /setting/system_out/set_up/7',
  'GET /agent/promoter/mode/01','GET /agent/promoter/mode/4','POST /agent/promoter/mode/2',
  'POST /download','GET /download/file','POST /r','GET /r/1','GET /queue/again/do_queue/11/6','GET /queue/stop/wrong_queue/011','POST /queue/stop/wrong_queue/11','GET /queue/again/do_queue/11/09','POST /queue/again/do_queue/11/10','GET /queue/again/do_queue/011/7','POST /queue/again/do_queue/11/7',
  'GET /setting/config/storage/synch/2','PUT /setting/config/storage/synch/02','PUT /setting/config/storage/synch/5',
  'GET /setting/config/storage/save_type/2','GET /setting/config/storage/save_type/01','GET /setting/config/storage/form/02','POST /setting/config/storage/Config','POST /setting/config/storage/02','GET /setting/config/storage/create/8',
  'GET /order/pay_offline/100','POST /supplier/order/pay_offline/01','POST /login','GET /extract/notifications/socket','GET /new_push','GET /setting/group/4',
  'GET /setting/city/add/01','GET /app/routine/info/extra','GET /app/routine/download'])(
  'leaves the prior alias and unrelated headers intact for %s',async route=>{
    const [method,path] = route.split(' ');
    const response = new Response(null);
    vi.spyOn(globalThis,'fetch').mockImplementation(async(input,options)=>{
      expect(String(input)).toBe(worker+'/api/admin'+path);
      expect(new Headers(options?.headers).get('Origin')).toBe(site);
      expect(new Headers(options?.headers).get('Sec-WebSocket-Protocol')).toBe('cinashop');
      return response;
    });
    expect(await proxy(path,method,{'Sec-WebSocket-Protocol':'cinashop'})).toBe(response);
  });

it('keeps the refund key, administrator scope and explicit gift choice on the exact PUT',async()=>{
  const bound = {
    'X-Recharge-Refund-Scope':'v1:admin:7','Idempotency-Key':id,
    'X-Admin-Confirmed':'recharge-refund:42:'+id+':retain:'+'a'.repeat(64),
  };
  const upstream = vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(null,{status:204}));
  expect((await proxy('/finance/recharge/42','PUT',bound)).status).toBe(204);
  expect(upstream).toHaveBeenCalledOnce();
  const [url, options] = upstream.mock.calls[0]!;
  expect(String(url)).toBe(worker+'/adminapi/finance/recharge/42');
  expect(options?.method).toBe('PUT');
  const sent = new Headers(options?.headers);
  for(const [key,value] of Object.entries(bound)) expect(sent.get(key)).toBe(value);
});

it('preserves the attachment review and request identity through the same-origin POST proxy',async()=>{
  const revision='a'.repeat(64), path='/system/replace_site_url';
  const review={'If-Match':'"'+revision+'"','Idempotency-Key':id,'X-Admin-Confirmed':'upload-origin:'+revision+':'+id};
  const upstream=vi.spyOn(globalThis,'fetch').mockImplementation(async(input,options)=>{
    expect(String(input)).toBe(worker+'/adminapi'+path);
    const sent=new Headers(options?.headers);
    for (const [name,value] of Object.entries(review)) expect(sent.get(name)).toBe(value);
    expect(sent.get('Origin')).toBe(worker);
    return new Response(null,{status:204});
  });
  expect((await proxy(path,'POST',{...review,Origin:'https://elsewhere.example'})).status).toBe(403);
  expect((await proxy(path,'POST',review)).status).toBe(204);
  expect(upstream).toHaveBeenCalledOnce();
});

it('passes the exact record version for a supervised dialogue and keeps HEAD in the same authorization domain', async () => {
  const path = '/app/wechat/kefu/chat_list?service_id=7&record_id=41';
  const version = '"' + 'c'.repeat(64) + '"';
  const upstream = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
    expect(String(input)).toBe(worker + '/adminapi' + path);
    expect(new Headers(options?.headers).get('If-Match')).toBe(version);
    return new Response(null, { status: 204 });
  });
  for (const method of ['GET', 'HEAD']) {
    expect((await proxy(path, method, { 'If-Match': version })).status).toBe(204);
    expect((await proxy(path, method, { Origin: 'https://foreign.invalid' })).status).toBe(403);
  }
  expect(upstream).toHaveBeenCalledTimes(2);
});

it('preserves the item refund quote and original actor and operation through Pages', async () => {
  const bound = { 'X-Refund-Operation-Scope': 'v1:admin:7', 'Idempotency-Key': id, 'If-Match': '"' + 'c'.repeat(64) + '"' };
  const upstream = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
  expect((await proxy('/order/open/refund/7', 'POST', bound)).status).toBe(204);
  const [url, options] = upstream.mock.calls[0]!;
  expect(String(url)).toBe(worker + '/adminapi/order/open/refund/7');
  expect(options?.redirect).toBe('manual');
  for (const [key, value] of Object.entries(bound)) expect(new Headers(options?.headers).get(key)).toBe(value);
});

it('keeps the implicit directory HEAD on the same private mount as GET', async () => {
  const upstream = vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(null,{status:204}));
  expect((await proxy('/r?limit=1','HEAD')).status).toBe(204);
  expect(upstream).toHaveBeenCalledOnce();
  const [url,options] = upstream.mock.calls[0]!;
  expect(String(url)).toBe(worker+'/adminapi/r?limit=1');
  expect(options?.method).toBe('HEAD');
  expect(options?.body ?? null).toBeNull();
});

it('forwards the confirmed recycle-only variant to the mounted system clear handler',async()=>{
  const path='/system/clear/recycle', revision='f'.repeat(64), confirmed='clear-recycle:'+revision+':'+id;
  const mounted=adminapiRoutes.routes.filter(r=>r.method==='GET' && r.path==='/system/clear/:type');
  expect(mounted.length).toBeGreaterThan(0);
  const upstream=vi.spyOn(globalThis,'fetch').mockImplementation(async(input,options)=>{
    const req=new Request(String(input),options);
    expect(req.url).toBe(worker+'/adminapi'+path);
    expect(req.headers.get('If-Match')).toBe('"'+revision+'"');
    expect(req.headers.get('Idempotency-Key')).toBe(id);
    expect(req.headers.get('Authori-zation')).toBe(auth);
    assertConfirmedGet(req,'X-Admin-Confirmed',()=>confirmed);
    return new Response(null,{status:204});
  });
  expect((await proxy(path,'GET',{'X-Admin-Confirmed':confirmed,'Idempotency-Key':id,'If-Match':'"'+revision+'"'})).status).toBe(204);
  expect(upstream).toHaveBeenCalledOnce();
});
