import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { withAdminAuthorityWriteTx, loadAdminAuthorityLiveActor, type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { supplierLoginTarget, targetLifetime } from '@/services/supplier/SupplierLoginTarget';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const grant='supplier_login.manage';
function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId!==0 || (live.level!==0 && (!live.keys.has(grant) || !live.keys.has('supplier_directory.manage'))))
    throw new AuthException('无权打开供应商登录入口',ApiErrorCode.ERR_AUTH);
}

export async function entry(c:Context<AppHonoEnv>) {
  const request=c.req.raw, id=Number(c.req.param('id'));
  if (request.method!=='GET') return c.body(null,405,{Allow:'GET'});
  if (!/^[1-9]\d{0,9}$/u.test(c.req.param('id') ?? '') || id>2147483647 || request.body!==null
    || request.headers.has('transfer-encoding') || (request.headers.get('content-length') ?? '0')!=='0'
    || /[?#]/u.test(request.url) || ['x-store-id','x-supplier-id','x-admin-id','x-user-id','x-merchant-id','x-tenant-id',
    'x-http-method','x-http-method-override','x-method-override','content-encoding'].some(key=>request.headers.has(key)))
    throw new ValidateException('供应商登录入口参数无效');
  assertAdminConfirmation(request,'X-Admin-Confirmed','supplier-login:'+id);
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  return jsonOk(c,await withAdminAuthorityWriteTx(c.get('container'),actor,grant,async(tx,live)=>{
    authorize(live);
    const deadline=Math.min(actor.expiresAt,Math.floor(Date.now()/1000)+targetLifetime), nonce=crypto.randomUUID();
    const link=await supplierLoginTarget(tx,c.env,id,deadline,nonce);
    await recordLegacyMutation(tx,{adminId:actor.id,path:'supplier/supplier/login/'+id,method:'GET',
      type:'supplier_login_entry',page:'打开供应商主账号登录入口',action:JSON.stringify({id,nonce,deadline})});
    authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
    if ((await supplierLoginTarget(tx,c.env,id,deadline,nonce)).target!==link.target)
      throw new HttpApiException('供应商资料已改变，请重新选择',409,409);
    await assertAdminLegacyProductReadDeadline(tx,actor);
    return link;
  }));
}
