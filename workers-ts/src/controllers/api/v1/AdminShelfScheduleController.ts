import { createHmac } from 'node:crypto';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { extractToken } from '@/middleware/auth';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { defineShelfSchedule, type ShelfDefinition } from '@/services/admin/AdminShelfSchedule';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const invalid=()=>new ValidateException('商品定时任务参数无效');
function text(value:unknown,max:number):value is string {
  return typeof value==='string' && value.trim()===value && [...value].length<=max
    && !/[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(value);
}
async function definition(req:Request):Promise<ShelfDefinition> {
  const data=await legacyWriteBody(req,4096);
  const {mark,type,name,title,cycle,is_open}=data;
  if(Object.keys(data).length!==6 || mark!=='auto_show' || type!==1
    || !text(name,50) || !name || !text(title,255) || typeof cycle!=='string'
    || !/^([1-9]|[1-5][0-9])$/u.test(cycle) || (is_open!==0 && is_open!==1))throw invalid();
  return {mark,type,name,title,cycle,is_open};
}
async function write(c:Context<AppHonoEnv>,id:number) {
  c.header('Referrer-Policy','no-referrer');
  const req=c.req.raw,h=req.headers,key=h.get('Idempotency-Key')??'',tag=h.get('If-Match');
  if(!Number.isSafeInteger(id) || id<0 || id>2147483647 || /[?#]/u.test(req.url)
    || new URL(req.url).pathname!=='/adminapi/system/timer/'+(id?'update/'+id:'save')
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key)
    || (tag!==null && !/^"[a-f0-9]{64}"$/u.test(tag))
    || ['content-encoding','x-admin-id','x-store-id','x-supplier-id','x-merchant-id','x-tenant-id','range',
      'x-original-method','x-method-override','x-http-method-override','x-http-method'].some(k=>h.has(k)))throw invalid();
  const revision=tag?.slice(1,-1);
  assertAdminConfirmation(req,'X-Admin-Confirmed',['shelf-schedule',id,revision??'preview',key].join(':'));
  const token=extractToken(c);
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  if(!token || actor.id!==c.get('socketAuthId') || actor.id!==c.get('adminInfo')?.id)throw invalid();
  const session=createHmac('sha256',c.env.APP_KEY).update(token).digest('hex');
  return jsonOk(c,await defineShelfSchedule(c.get('container'),actor,c.env.APP_KEY,
    {id,key,session,revision,definition:await definition(req)}));
}
export const save=(c:Context<AppHonoEnv>)=>write(c,0);
export const update=(c:Context<AppHonoEnv>)=>write(c,Number(c.req.param('id')));
