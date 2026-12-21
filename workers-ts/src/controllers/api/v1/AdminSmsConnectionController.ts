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
import { binding, changed, connection, connectionType } from '@/services/notification/SmsConnection';
import { confirmTemplates, smsSetupCatalog, usePublicTemplate } from '@/services/notification/SmsAccountSetup';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
type Operation = 'preview'|'login'|'logout';
const invalid = () => new ValidateException('请核对短信账号和操作确认信息');
const enrollType = 'sms_enrollment';

function operation(c:C, logout:boolean) {
  const req = c.req.raw, h = req.headers, id = h.get('idempotency-key');
  const key = h.get('x-admin-confirmed');
  const mode:Operation = logout ? 'logout' : key==='sms-preview' ? 'preview' : 'login';
  if (!id || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id) ||
    key!=='sms-'+mode || /[?#]/u.test(req.url) || (h.has('origin') && h.get('origin')!==new URL(req.url).origin) ||
    (h.get('sec-fetch-site')??'same-origin')!=='same-origin' || (h.get('sec-fetch-dest')??'empty')!=='empty' ||
    ['x-admin-id','x-tenant-id','x-division-id','x-user-id','x-merchant-id','x-store-id','x-supplier-id',
      'x-method-override','x-http-method-override','x-original-method','x-http-method','content-encoding',
      'purpose','sec-purpose','x-purpose','x-moz','range','if-modified-since','if-none-match'].some(name=>h.has(name))) throw invalid();
  c.header('Referrer-Policy','no-referrer');
  const actor = {id:c.get('adminId')??0, authVersion:c.get('socketAuthVersion')??'', expiresAt:c.get('socketTokenExp')??0};
  const grant = logout?'sms_logout.manage':'sms_connect.manage', container = c.get('container');
  const path = '/sms/connection/'+id;
  const authorize = (live:AdminAuthorityLiveActor) => {
    const keys = [grant,'notification.manage','sms_login.view','sms_account.view'];
    if (!logout) keys.push('sms_public_templates.view');
    if (live.divisionId!==0 || (live.level!==0 && !keys.every(k=>live.keys.has(k))))
      throw new AuthException('无权更改短信账号连接',ApiErrorCode.ERR_AUTH);
  };
  const read = <T>(fn:(db:DbClient)=>Promise<T>)=>adminReadSnapshot(container,async ({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,grant));
    const value = await fn(db);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return value;
  }).catch(adminAuthorityWriteError);
  const write = <T>(fn:(tx:DbClient)=>Promise<T>)=>withAdminAuthorityWriteTx(container,actor,grant,async (tx,live)=>{
    authorize(live);
    await tx.execute(sql`LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const result = await fn(tx);
    await assertAdminLegacyProductReadDeadline(tx,actor);
    return result;
  });
  const state = async (db:DbClient, expected:string)=>{
    const history = await db.select().from(systemLog).where(and(eq(systemLog.type,connectionType),eq(systemLog.path,path))).limit(2);
    const [last] = await db.select().from(systemLog).where(eq(systemLog.type,connectionType)).orderBy(desc(systemLog.id)).limit(1);
    const [adoption] = await db.select().from(systemLog).where(and(eq(systemLog.type,enrollType),eq(systemLog.path,path))).limit(1);
    if (adoption && (logout || mode==='preview' || adoption.adminId!==actor.id || !adoption.action.startsWith(expected+':')))
      throw changed();
    const [row] = history;
    if (history.length && (history.length!==1 || last?.id!==row.id || row.adminId!==actor.id || row.method!==req.method ||
      row.storeId || row.merchantId || row.action!==expected)) throw changed();
    return {replay:!!row,revision:last?.id??0};
  };
  const save = async (db:DbClient,action:string,type=connectionType) => {
    await recordLegacyMutation(db,{type,action,adminId:actor.id,method:req.method,path,
      page:logout?'退出平台短信账号':type===enrollType?'领取短信公共模板':'连接平台短信账号'});
  };
  return {id,mode,actor,path,read,write,state,save};
}

export async function logout(c:C) {
  const op = operation(c,true);
  await op.write(async tx=>{
    if (!(await op.state(tx,'logout')).replay) await op.save(tx,'logout');
    if (!(await op.state(tx,'logout')).replay || (await connection(tx,c.env)).connected) throw changed();
  });
  return jsonOk(c,{request_id:op.id,is_login:false},'退出成功');
}

export async function configure(c:C) {
  const op = operation(c,false), body = await legacyWriteBody(c.req.raw,16384);
  const preview = op.mode==='preview';
  const {sms_account:account, plan, targets} = body;
  if (typeof account!=='string' || !/^[A-Za-z0-9_.@-]{5,64}$/u.test(account) ||
    Object.keys(body).length!==(preview?1:3)) throw invalid();
  if (!preview && (typeof plan!=='string' || !/^\d{10}\.[a-f0-9]{64}$/u.test(plan) || !Array.isArray(targets) ||
    targets.length>1000 || targets.some(id=>!Number.isSafeInteger(id) || id<1))) throw invalid();

  const {digest,receipt,before} = await op.read(async db=>{
    const config = binding(c.env);
    if (account!==config.account) throw invalid();
    const {digest} = config;
    const receipt = 'login:'+digest(['login',op.path,op.actor.id])+':'+digest([plan,targets]);
    return {digest,receipt,before:await op.state(db,receipt)};
  });
  const success = () => jsonOk(c,{request_id:op.id,is_login:true,remaining:0},'登录成功');
  if (before.replay) return success();
  const assertCurrent = async (db:DbClient)=>{
    const current = await op.state(db,receipt);
    if (current.revision!==before.revision || current.replay) throw changed();
  };
  const check = ()=>op.read(assertCurrent);
  const now = ()=>Math.floor(Date.now()/1000);
  const expires = preview ? now()+900 : Number(String(plan).split('.')[0]);
  const valid = ()=>{ if (expires<=now() || expires>now()+900) throw changed(); };
  valid();
  const rows = await smsSetupCatalog(c.env,check);
  const missing = rows.filter(item=>!item.is_have);
  const selected = preview ? missing.map(item=>item.id) : targets as number[];
  const snapshot = confirmTemplates(rows,selected);
  const proof = expires+'.'+digest([op.actor.id,op.id,before.revision,expires,selected,snapshot]);
  if (preview) return jsonOk(c,{request_id:op.id,plan:proof,templates:missing});
  if (plan!==proof || missing.some(row=>row.status!==1)) throw changed();

  // Adopt at most one template per call. A subsequent read of the same
  // approved catalog must confirm ownership before the login can commit.
  if (missing.length) {
    const item = missing[0];
    const target = digest(['template',item.id,item.templateid]);
    const intent = receipt+':'+target;
    await op.write(async tx=>{
      await assertCurrent(tx);
      valid();
      const prior = await tx.select().from(systemLog).where(and(eq(systemLog.type,enrollType),
        like(systemLog.action,'%:'+target))).limit(1);
      if (prior.length) throw new HttpApiException('模板领取结果待核对，不能重复提交',409,409);
      await op.save(tx,intent,enrollType);
      await assertCurrent(tx);
    });
    await usePublicTemplate(c.env,item);
    await check();
    return jsonOk(c,{request_id:op.id,is_login:false,remaining:missing.length},'请继续核对领取状态');
  }
  await op.write(async tx=>{
    await assertCurrent(tx);
    valid();
    await op.save(tx,receipt);
    if (!(await op.state(tx,receipt)).replay || !(await connection(tx,c.env)).connected) throw changed();
  });
  return success();
}
