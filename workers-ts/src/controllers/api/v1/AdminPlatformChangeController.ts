import { createHmac } from 'node:crypto';
import { and, desc, eq, like, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemLog } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { codeScope, mobile } from '@/services/notification/OnePassVerification';
import { loginRevision, platformLoginType } from '@/services/waybill/LegacyPlatformAccount';
import { changeConfig, changeLegacyAccount, type Change } from '@/services/waybill/LegacyPlatformChange';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const conflict=()=>new HttpApiException('账号或验证码状态已变化，请核对原请求',409,409);
const invalid=()=>new ValidateException('请核对平台账号、验证手机号和确认信息');

async function execute(c:Context<AppHonoEnv>,kind:Change) {
  c.header('Referrer-Policy','no-referrer');
  const req=c.req.raw,h=req.headers,id=h.get('idempotency-key'),challenge=h.get('x-admin-challenge');
  const confirmation=h.get('x-admin-confirmed'), operation='serve-'+kind, checking=confirmation===operation+'-check';
  if (!id || !uuid.test(id) || (!checking && confirmation!==operation) ||
    (checking?challenge!==null:!challenge || challenge===id || !uuid.test(challenge)) || /[?#]/u.test(req.url) ||
    (h.has('origin') && h.get('origin')!==new URL(req.url).origin) ||
    (h.get('sec-fetch-site')??'same-origin')!=='same-origin' || (h.get('sec-fetch-dest')??'empty')!=='empty' ||
    ['x-admin-id','x-tenant-id','x-store-id','x-division-id','x-user-id','x-supplier-id','x-merchant-id',
      'x-method-override','x-http-method-override','x-original-method','x-http-method','content-encoding',
      'purpose','sec-purpose','x-purpose','x-moz','if-none-match','if-modified-since','range'].some(k=>h.has(k))) throw invalid();

  const grant='serve_'+kind+'.manage', container=c.get('container'), path='/onepass/change/'+id;
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  const allow=(live:AdminAuthorityLiveActor)=>{
    if(live.divisionId!==0 || (live.level!==0 &&
      ![grant,'serve_login.manage','serve_captcha.manage','serve_account.view','express.manage','waybill.manage',
        'notification.manage','sms_account.view'].every(key=>live.keys.has(key))))
      throw new AuthException('无权变更一号通账号',ApiErrorCode.ERR_AUTH);
  };
  const read=<T>(fn:(db:DbClient)=>Promise<T>)=>adminReadSnapshot(container,async({db})=>{
    allow(await loadAdminAuthorityReadActor(db,actor,grant));
    const result=await fn(db);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return result;
  }).catch(adminAuthorityWriteError);
  const records=(db:DbClient)=>db.select().from(systemLog).where(and(eq(systemLog.type,platformLoginType),
    eq(systemLog.path,path))).orderBy(systemLog.id).limit(3);
  const own=(row:typeof systemLog.$inferSelect)=>row.adminId===actor.id && row.method==='POST' && !row.merchantId && !row.storeId;
  const success=()=>jsonOk(c,{request_id:id,operation:kind,accepted:true},'平台已受理账号变更，请重新登录');
  const body=await legacyWriteBody(req,1024);
  if (checking) {
    if (Object.keys(body).length) throw invalid();
    await read(async db=>{
      const rows=await records(db);
      if(rows.length!==2 || !rows.every(own) || !rows[0].action.startsWith('pending:'+kind+':') ||
        !/^pending:(phone|password):[a-f0-9]{64}$/u.test(rows[0].action) ||
        rows[1].action!==rows[0].action.replace(/^pending:/u,'accepted:')) throw conflict();
    });
    return success();
  }
  const {account,phone,verify_code:code}=body;
  if(Object.keys(body).length!==3 || typeof account!=='string' || !/^[A-Za-z0-9_.@-]{5,64}$/u.test(account) ||
    typeof phone!=='string' || !mobile.test(phone) || typeof code!=='string' || !/^\d{4,8}$/u.test(code)) throw invalid();
  const config=await read(async()=>changeConfig(c.env,kind,account,phone));
  const scope=codeScope(c.env.APP_KEY,phone);
  const summary=kind+':'+createHmac('sha256',c.env.APP_KEY).update('cinashop.onepass.change.v1\0')
    .update(JSON.stringify([account,config.current,phone,challenge,actor.id,id,kind])).digest('hex');
  const current=async(db:DbClient)=>{
    const version=await loginRevision(db,c.env,true);
    const latest=await db.select().from(systemLog).where(and(eq(systemLog.type,'onepass_verification'),
      like(systemLog.action,scope+'%'))).orderBy(desc(systemLog.id)).limit(2);
    const now=Math.floor(Date.now()/1000);
    if (latest.length!==2 || !latest.every(row=>own(row) && row.path==='/onepass/verification/'+challenge &&
      row.addTime<=now && now-row.addTime<300) || latest[0].action!==scope+'sent:serve' ||
      latest[1].action!==scope+'send:serve' || (await records(db)).length) throw conflict();
    const [registration]=await db.select({id:systemLog.id}).from(systemLog).where(and(eq(systemLog.type,'serve_registration'),
      like(systemLog.action,'%:'+challenge+':%'))).limit(1);
    if (registration) throw conflict();
    return version;
  };
  const revision=await read(current);
  const check=()=>read(current);
  const journal=(finish:boolean)=>withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
    allow(live);
    await tx.execute(sql`LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    if(finish) {
      const rows=await records(tx);
      const [last]=await tx.select().from(systemLog).where(eq(systemLog.type,platformLoginType)).orderBy(desc(systemLog.id)).limit(1);
      if(rows.length!==1 || rows[0].id!==last?.id || !own(rows[0]) || rows[0].action!=='pending:'+summary) throw conflict();
    } else {
      if(await current(tx)!==revision) throw conflict();
      await recordLegacyMutation(tx,{adminId:actor.id,method:'POST',type:'onepass_verification',path,
        action:scope+'consumed:'+kind,page:'使用平台验证码'});
    }
    await recordLegacyMutation(tx,{adminId:actor.id,method:'POST',type:platformLoginType,path,
      action:(finish?'accepted:':'pending:')+summary,page:kind==='phone'?'一号通换绑手机':'修改一号通密码'});
    await assertAdminLegacyProductReadDeadline(tx,actor);
  });
  await changeLegacyAccount(c.env,kind,config,code,check,()=>journal(false));
  await journal(true);
  return success();
}

export const password=(c:Context<AppHonoEnv>)=>execute(c,'password');
export const phone=(c:Context<AppHonoEnv>)=>execute(c,'phone');
