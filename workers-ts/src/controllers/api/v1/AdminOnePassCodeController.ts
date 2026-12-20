import { createHmac } from 'node:crypto';
import { and, desc, eq, gte, like, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemLog } from '@/models/schema';
import { withAdminAuthorityWriteTx } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { checkRecipient, mobile, requestOnePassCode, type CodeAction } from '@/services/notification/OnePassVerification';
import { ApiErrorCode, AuthException, HttpApiException, RateLimitException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

type C = Context<AppHonoEnv>;
const grants = { serve:'serve_captcha.manage', check:'serve_code_check.manage', sms:'sms_captcha.manage' };
const type = 'onepass_verification';
const pathFor = (id:string) => '/onepass/verification/' + id;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const invalid = () => new ValidateException('请核对手机号、验证码及操作确认信息');
const conflict = () => new HttpApiException('验证码请求已使用、过期或不匹配',409,409);
const throttle = (seconds:number) => new RateLimitException('验证码操作过于频繁，请稍后重试',seconds);

async function parse(request: Request, action: CodeAction) {
  const h = request.headers, id = h.get('idempotency-key'), challenge = h.get('x-admin-challenge');
  if (!id || !uuid.test(id) || h.get('x-admin-confirmed') !== 'onepass-code-' + action ||
    (action === 'check' ? !challenge || !uuid.test(challenge) || challenge === id : challenge !== null) ||
    /[?#]/u.test(request.url) || (h.has('origin') && h.get('origin') !== new URL(request.url).origin) ||
    (h.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin' || (h.get('sec-fetch-dest') ?? 'empty') !== 'empty' ||
    ['x-admin-id','x-tenant-id','x-store-id','x-division-id','x-user-id','x-supplier-id','x-merchant-id',
      'x-method-override','x-http-method-override','x-original-method','x-http-method','content-encoding',
      'purpose','sec-purpose','x-purpose','x-moz','if-none-match','if-modified-since','range'].some(key=>h.has(key))) throw invalid();
  let data: Record<string,unknown>;
  if (/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/iu.test(h.get('content-type') ?? '')) {
    const raw = await readBoundedUtf8Text(request,1024);
    try { decodeURIComponent(raw); } catch { throw invalid(); }
    const params = new URLSearchParams(raw);
    if (new Set(params.keys()).size !== raw.split('&').length) throw invalid();
    data = Object.fromEntries(params);
  } else data = await legacyWriteBody(request,1024);
  const { phone, verify_code: code } = data;
  if (typeof phone !== 'string' || !mobile.test(phone) || Object.keys(data).length !== (action === 'check' ? 2 : 1))
    throw invalid();
  if (action === 'check') {
    if (typeof code !== 'string' || !/^\d{4,8}$/u.test(code)) throw invalid();
    return { id, challenge, phone, code };
  }
  return { id, challenge, phone, code:undefined };
}

async function run(c:C, action:CodeAction) {
  c.header('Referrer-Policy','no-referrer');
  const { id, challenge, phone, code } = await parse(c.req.raw, action);
  const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '', expiresAt:c.get('socketTokenExp') ?? 0 };
  const grant = grants[action], checking = action === 'check', path = pathFor(id);
  const journal = (finish:boolean) => withAdminAuthorityWriteTx(c.get('container'),actor,grant,async (tx, live)=>{
    const required = [grant,'notification.manage','sms_account.view'];
    if (checking) required.push(grants.serve);
    if (live.divisionId !== 0 || (live.level !== 0 && !required.every(key=>live.keys.has(key))))
      throw new AuthException('无权操作一号通验证码',ApiErrorCode.ERR_AUTH);
    checkRecipient(c.env,action,phone);
    // Both senders share a recipient budget. A committed attempt counts even
    // when the provider times out or a later authority check fails.
    const scope = createHmac('sha256',c.env.APP_KEY).update('cinashop.onepass.code.v1\0').update(phone).digest('hex') + ':';
    const intent = scope + (checking ? 'check:' + challenge : 'send:' + action);
    const receipt = scope + (checking ? 'verified:' + challenge : 'sent:' + action);
    await tx.execute(sql`LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const now = Math.floor(Date.now()/1000);
    const same = await tx.select().from(systemLog).where(and(eq(systemLog.type,type),eq(systemLog.path,path))).limit(2);
    const own = (row: typeof systemLog.$inferSelect) => row.adminId === actor.id && !row.storeId && !row.merchantId &&
      row.method === 'POST' && row.addTime <= now;
    if (finish ? same.length !== 1 || !own(same[0]) || same[0].action !== intent || now-same[0].addTime >= 60 : same.length)
      throw conflict();

    const latest = await tx.select().from(systemLog).where(and(eq(systemLog.type,type),
      like(systemLog.action,scope+'%'),gte(systemLog.addTime,now-86400))).orderBy(desc(systemLog.id)).limit(51);
    if (latest.length > 50 || latest.some(row=>row.addTime>now)) throw conflict();
    const sends = latest.filter(row=>row.action.startsWith(scope+'send:'));
    if (finish && latest[0]?.id !== same[0].id) throw conflict();
    if (checking) {
      const send = sends[0];
      if (!send || !own(send) || send.action !== scope+'send:serve' || send.path !== pathFor(challenge!) ||
        now-send.addTime >= 300) throw conflict();
      const after = latest.filter(row=>row.id>send.id).reverse();
      if (!after.length || !own(after[0]) || after[0].action !== scope+'sent:serve' || after[0].path !== send.path ||
        after.slice(1).some(row=>!own(row) || row.action !== intent)) throw conflict();
      if (!finish && after.length >= 4) throw throttle(300-(now-send.addTime));
      if (!finish && after.length>1 && now-latest[0].addTime < 10) throw throttle(10-(now-latest[0].addTime));
    } else if (!finish) {
      if (sends.length >= 5) throw throttle(Math.max(1,86400-(now-sends[4].addTime)));
      if (sends.length && now-sends[0].addTime < 60) throw throttle(60-(now-sends[0].addTime));
      const byAdmin = await tx.select({at:systemLog.addTime}).from(systemLog).where(and(eq(systemLog.type,type),
        eq(systemLog.adminId,actor.id),like(systemLog.action,'%:send:%'),gte(systemLog.addTime,now-86400)))
        .orderBy(desc(systemLog.id)).limit(10);
      if (byAdmin.length >= 10) throw throttle(Math.max(1,86400-(now-byAdmin[9].at)));
    }
    await recordLegacyMutation(tx,{ adminId:actor.id,type,path,method:'POST',action:finish?receipt:intent,
      page:checking?'核对一号通验证码':action==='serve'?'发送一号通平台验证码':'发送短信账号验证码' });
    await assertAdminLegacyProductReadDeadline(tx,actor);
  });

  await journal(false);
  await requestOnePassCode(action,phone,code);
  await journal(true);
  return jsonOk(c,{request_id:id,...(checking?{verified:true}:{sent:true})},checking?'校验成功':'发送成功');
}

export const send = (c:C) => run(c,'serve');
export const check = (c:C) => run(c,'check');
export const sms = (c:C) => run(c,'sms');
