import { createHmac } from 'node:crypto';
import { and, desc, eq, like, or, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemLog } from '@/models/schema';
import { withAdminAuthorityWriteTx } from '@/services/admin/AdminAuthorityWriteService';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { registrationConfig, registerLegacySms } from '@/services/notification/LegacySmsRegistration';
import { codeScope } from '@/services/notification/OnePassVerification';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const grant = 'sms_register.manage', type = 'sms_registration';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const conflict = () => new HttpApiException('注册请求或验证码不可用，请核对原请求',409,409);
const invalid = () => new ValidateException('请核对注册及确认信息');

export async function register(c:Context<AppHonoEnv>) {
  c.header('Referrer-Policy','no-referrer');
  const request = c.req.raw, headers = request.headers;
  const id = headers.get('idempotency-key'), challenge = headers.get('x-admin-challenge');
  const confirmation = headers.get('x-admin-confirmed'), checking = confirmation==='sms-register-check';
  if (!id || !uuid.test(id) || (!checking && confirmation!=='sms-register') ||
    (checking ? challenge!==null : !challenge || !uuid.test(challenge) || challenge===id) ||
    /[?#]/u.test(request.url) || (headers.has('origin') && headers.get('origin')!==new URL(request.url).origin) ||
    (headers.get('sec-fetch-site')??'same-origin')!=='same-origin' || (headers.get('sec-fetch-dest')??'empty')!=='empty' ||
    ['x-admin-id','x-tenant-id','x-store-id','x-division-id','x-user-id','x-supplier-id','x-merchant-id',
      'x-method-override','x-http-method-override','x-original-method','x-http-method','content-encoding',
      'purpose','sec-purpose','x-purpose','x-moz','if-none-match','if-modified-since','range'].some(key=>headers.has(key))) throw invalid();
  const input = await legacyWriteBody(request,2048);
  const code = input.code;
  if (checking ? Object.keys(input).length!==0 : Object.keys(input).length!==5 ||
    typeof code!=='string' || !/^\d{4,8}$/u.test(code)) throw invalid();

  const actor = {id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  const path = '/sms/register/'+id;
  const journal = (finish:boolean) => withAdminAuthorityWriteTx(c.get('container'),actor,grant,async(tx,live)=>{
    if (live.divisionId!==0 || (live.level!==0 &&
      ![grant,'sms_captcha.manage','sms_account.view','notification.manage'].every(k=>live.keys.has(k))))
      throw new AuthException('无权注册平台短信账号',ApiErrorCode.ERR_AUTH);
    await tx.execute(sql`LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const own = (row:typeof systemLog.$inferSelect) => row.adminId===actor.id && !row.storeId && !row.merchantId && row.method==='POST';
    if (checking) {
      const rows = await tx.select().from(systemLog).where(and(eq(systemLog.type,type),eq(systemLog.path,path)))
        .orderBy(systemLog.id).limit(3);
      if (rows.length!==2 || !rows.every(own) || !/^[a-f0-9]{64}:[a-f0-9-]{36}:[a-f0-9]{64}:pending$/u.test(rows[0].action) ||
        rows[1].action!==rows[0].action.replace(/:pending$/u,':accepted')) throw conflict();
      await assertAdminLegacyProductReadDeadline(tx,actor);
      return;
    }
    const config = registrationConfig(c.env,input);
    const digest = (value:unknown) => createHmac('sha256',c.env.APP_KEY).update('cinashop.sms.register.v1\0')
      .update(JSON.stringify(value)).digest('hex');
    const scope = digest(config.account)+':';
    const prefix = scope+challenge+':'+digest([config.phone,config.url,config.sign,challenge])+':';
    const prior = await tx.select().from(systemLog).where(and(eq(systemLog.type,type),
      or(eq(systemLog.path,path),like(systemLog.action,scope+'%'),like(systemLog.action,'%:'+challenge+':%')))).limit(2);
    if (finish ? prior.length!==1 || prior[0].path!==path || !own(prior[0]) || prior[0].action!==prefix+'pending' : prior.length)
      throw conflict();
    if (!finish) {
      const phoneKey = codeScope(c.env.APP_KEY,config.phone);
      const latest = await tx.select().from(systemLog).where(and(eq(systemLog.type,'onepass_verification'),
        like(systemLog.action,phoneKey+'%'))).orderBy(desc(systemLog.id)).limit(2);
      const now = Math.floor(Date.now()/1000);
      if (latest.length!==2 || !latest.every(row=>own(row) && row.path==='/onepass/verification/'+challenge &&
        row.addTime<=now && now-row.addTime<300) || latest[0].action!==phoneKey+'sent:sms' ||
        latest[1].action!==phoneKey+'send:sms') throw conflict();
    }
    await recordLegacyMutation(tx,{type,path,action:prefix+(finish?'accepted':'pending'),adminId:actor.id,
      method:'POST',page:finish?'短信账号注册确认':'申请注册短信账号'});
    await assertAdminLegacyProductReadDeadline(tx,actor);
    return config;
  });
  const config = await journal(false);
  if (!checking) {
    if (!config || typeof code!=='string') throw conflict();
    await registerLegacySms(config,code);
    await journal(true);
  }
  return jsonOk(c,{request_id:id,registered:true},'短信账号注册成功');
}
