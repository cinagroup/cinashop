import { and, eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemLog } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { loginBinding, loginRevision, platformLoginType, readLegacyPlatform } from '@/services/waybill/LegacyPlatformAccount';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const grant = 'serve_login.manage';
const conflict = () => new HttpApiException('登录已变更或请求编号已使用',409,409);
const invalid = () => new ValidateException('请核对登录账号和确认信息');
const allow = (live:AdminAuthorityLiveActor) => {
  if (live.divisionId!==0 || (live.level!==0 &&
    ![grant,'express.manage','waybill.manage','notification.manage','sms_account.view','serve_account.view'].every(k=>live.keys.has(k))))
    throw new AuthException('无权登录平台服务账号',ApiErrorCode.ERR_AUTH);
};

export async function login(c:Context<AppHonoEnv>) {
  c.header('Referrer-Policy','no-referrer');
  const req=c.req.raw, h=req.headers, id=h.get('idempotency-key');
  if (!id || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id) ||
    h.get('x-admin-confirmed')!=='serve-login' || /[?#]/u.test(req.url) ||
    (h.has('origin') && h.get('origin')!==new URL(req.url).origin) ||
    (h.get('sec-fetch-site')??'same-origin')!=='same-origin' || (h.get('sec-fetch-dest')??'empty')!=='empty' ||
    ['x-admin-id','x-tenant-id','x-store-id','x-division-id','x-user-id','x-supplier-id','x-merchant-id','x-admin-challenge',
      'x-method-override','x-http-method-override','x-original-method','x-http-method','content-encoding',
      'purpose','sec-purpose','x-purpose','x-moz','if-none-match','if-modified-since','range'].some(k=>h.has(k))) throw invalid();
  const input=await legacyWriteBody(req,1024);
  if (Object.keys(input).length!==1 || typeof input.account!=='string' || !/^[A-Za-z0-9_.@-]{5,64}$/u.test(input.account)) throw invalid();
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  const container=c.get('container'), path='/onepass/login/'+id;
  let revision:number|undefined;
  const authorize=()=>adminReadSnapshot(container,async({db})=>{
    allow(await loadAdminAuthorityReadActor(db,actor,grant));
    const [used]=await db.select({id:systemLog.id}).from(systemLog)
      .where(and(eq(systemLog.type,platformLoginType),eq(systemLog.path,path))).limit(1);
    if (used) throw conflict();
    const current=await loginRevision(db,c.env,false);
    revision??=current;
    await assertAdminLegacyProductReadDeadline(db,actor);
    return current;
  }).catch(adminAuthorityWriteError);
  await readLegacyPlatform(c.env,authorize,input.account);
  await withAdminAuthorityWriteTx(container,actor,grant,async(tx,live)=>{
    allow(live);
    await tx.execute(sql`LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    if (await loginRevision(tx,c.env,false)!==revision) throw conflict();
    await recordLegacyMutation(tx,{type:platformLoginType,adminId:actor.id,path,method:'POST',
      page:'登录一号通平台账号',action:loginBinding(c.env,actor.id,path)});
    if (await loginRevision(tx,c.env,true)===revision) throw conflict();
    await assertAdminLegacyProductReadDeadline(tx,actor);
  });
  return jsonOk(c,{request_id:id,is_login:true},'登录成功');
}
