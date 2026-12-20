import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { queueWaybill } from '@/services/admin/AdminQueueWaybill';
import { retryManualQueue } from '@/services/admin/AdminManualQueueRetry';
import { AuthException,ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const invalid=()=>new ValidateException('请核对发货任务和交付清单');
function manifest(raw:string|null,kind:number){
  if(raw===null)return [];
  if(!raw || raw.length>(kind===10?4096:1280))throw invalid();
  const rows=raw.split(','),ids=new Set<number>(),numbers=new Set<string>();
  if(rows.length>10)throw invalid();
  return rows.map(line=>{
    if(kind===9 || kind===10){
      const parts=/^([1-9]\d{0,9}):([A-Za-z0-9_-]+)$/u.exec(line);
      if(!parts)throw invalid();
      const id=Number(parts[1]),value=parts[2];
      if(id>2147483647 || ids.has(id))throw invalid();
      ids.add(id);
      if(kind===9){
        if(!/^[1-9]\d{0,9}$/u.test(value) || Number(value)>2147483647)throw invalid();
        return {id,rider:Number(value)};
      }
      const content=Buffer.from(value,'base64url').toString('utf8');
      if(!content || Buffer.from(content).toString('base64url')!==value)throw invalid();
      return {id,content};
    }
    const match=/^([1-9]\d{0,9}):([A-Za-z0-9_-]{1,50}):([A-Za-z0-9][A-Za-z0-9_-]{0,63})$/u.exec(line);
    if(!match)throw invalid();
    const id=Number(match[1]),code=match[2],number=match[3];
    if(id>2147483647 || ids.has(id) || numbers.has(number.toUpperCase()))throw invalid();
    ids.add(id);numbers.add(number.toUpperCase());
    return {id,code,number};
  }).sort((a,b)=>a.id-b.id);
}

export const confirm:MiddlewareHandler<AppHonoEnv>=async(c,next)=>{
  c.header('Cache-Control','private, no-store');
  c.header('Referrer-Policy','no-referrer');
  c.header('Pragma','no-cache');
  if(c.req.method!=='GET')return c.body(null,405,{Allow:'GET'});
  const req=c.req.raw,id=Number(c.req.param('id')),h=req.headers,tag=h.get('If-Match'),key=h.get('Idempotency-Key')??'';
  const stopping=c.req.param('type')===undefined;
  const kind=stopping?8:Number(c.req.param('type'));
  assertConfirmedGet(req,'X-Admin-Confirmed',()=>[stopping?'queue-stop':'queue-retry',id,kind,
    tag?.slice(1,-1)??(h.has('X-Dispatch-Manifest')?'review':'pending'),key].join(':'));
  if(![7,8,9,10].includes(kind) || (kind===8 && h.has('X-Dispatch-Manifest')) || !Number.isInteger(id) || id<1 || id>2147483647 || /[?#]/u.test(req.url)
    || new URL(req.url).pathname!==(stopping?'/adminapi/queue/stop/wrong_queue/'+id:'/adminapi/queue/again/do_queue/'+id+'/'+kind)
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key)
    || (tag!==null && (!/^"[a-f0-9]{64}"$/u.test(tag) || (kind!==8 && !h.has('X-Dispatch-Manifest'))))
    || ['x-admin-id','x-store-id','x-user-id','x-supplier-id','x-merchant-id','x-tenant-id','range','content-encoding',
      'x-original-method','x-http-method','x-http-method-override','x-method-override'].some(k=>h.has(k)))throw invalid();
  await next();
};

export async function retry(c:Context<AppHonoEnv>){
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  if(!actor.id || actor.id!==c.get('socketAuthId') || actor.id!==c.get('adminInfo')?.id)throw new AuthException('请重新登录');
  const kind=Number(c.req.param('type'));
  if(kind===8)return waybill(c,false);
  return jsonOk(c,await retryManualQueue(c.get('container'),c.env,actor,{
    id:Number(c.req.param('id')),key:c.req.header('Idempotency-Key')!,tag:c.req.header('If-Match'),
    kind,items:manifest(c.req.raw.headers.get('X-Dispatch-Manifest'),kind),
  }));
}

function waybill(c:Context<AppHonoEnv>,stop:boolean){
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  if(!actor.id || actor.id!==c.get('socketAuthId') || actor.id!==c.get('adminInfo')?.id)throw new AuthException('请重新登录');
  return queueWaybill(c.get('container'),c.env,actor,{id:Number(c.req.param('id')),stop,
    key:c.req.header('Idempotency-Key')!,tag:c.req.header('If-Match')?.slice(1,-1)}).then(data=>jsonOk(c,data));
}

export function stop(c:Context<AppHonoEnv>){return waybill(c,true);}
