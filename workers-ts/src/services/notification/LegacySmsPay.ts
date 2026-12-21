import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, like, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { codeDeadline, codeImage } from '@/services/waybill/OnePassAccount';
import { readOnePassEnvelope } from '@/services/waybill/OnePassUsage';
import { ApiException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { binding, changed, connection, type ConnectionEnv } from './SmsConnection';

type PayEnv = ConnectionEnv & { CRMEB_LEGACY_SMS_NOTIFY_ORIGIN?: string };
type Quote = { mealId:number; page:number };
type Receipt = { id:string; actor:number; revision:number; price:string; num:number };
const event = 'sms_meal_code';
const now = () => Math.floor(Date.now()/1000);
const path = (id:string) => '/sms/meal/'+id;
const conflict = () => new HttpApiException('请核对已有短信套餐申请，勿重复提交',409,409);
export const invalid = () => new ValidateException('短信套餐申请或通知无效');
export const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const order = /^[A-Za-z0-9_-]{1,64}$/u;
export function positive(value:unknown) {
  if (!['string','number'].includes(typeof value) || !/^[1-9]\d{0,15}$/u.test(String(value)) ||
    !Number.isSafeInteger(Number(value))) throw invalid();
  return Number(value);
}
export function money(value:unknown) {
  if (typeof value!=='string' || !/^(0|[1-9]\d{0,10})(\.\d{1,2})?$/u.test(value) || Number(value)<=0) throw invalid();
  const [units, fraction=''] = value.split('.');
  return units+'.'+fraction.padEnd(2,'0');
}

export function smsPayment(env:PayEnv) {
  const { account } = binding(env);
  const token = env.CRMEB_LEGACY_SMS_WIRE_TOKEN ?? '', origin = env.CRMEB_LEGACY_SMS_NOTIFY_ORIGIN;
  if (!origin || !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u.test(origin) ||
    origin.endsWith('.local') || origin.endsWith('.localhost') || origin.length>253 ||
    account!==env.CRMEB_LEGACY_SMS_ACCOUNT || !/^[A-Za-z0-9_.@-]{5,64}$/u.test(account) ||
    !token || !/^[a-f0-9]{32}$/u.test(token)) throw new ServiceUnavailableException('请核对短信套餐账号和通知地址');
  const endpoint = origin+'/api/sms/pay/notify';
  const hash = (...data:unknown[]) => createHmac('sha256',env.APP_KEY).update('cinashop.sms.meal.v1\0')
    .update(JSON.stringify(data)).digest('hex');
  const signature = (r:Receipt, exp:number) => hash('notice',endpoint,account,token,r.id,r.revision,r.actor,money(r.price),r.num,exp);
  async function check(db:DbClient, revision?:number) {
    const state = await connection(db,env);
    if (!state.connected || (revision!==undefined && revision!==state.revision)) throw changed();
    return state.revision;
  }
  async function lock(db:DbClient) {
    await db.execute(sql`LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
  }
  async function events(db:DbClient,r:Receipt) {
    const rows = await db.select().from(systemLog).where(and(eq(systemLog.type,event),eq(systemLog.path,path(r.id))))
      .orderBy(systemLog.id).limit(4);
    if (rows.length>3 || rows.some((row,i)=>row.storeId || row.merchantId || row.method!=='POST' ||
      row.adminId!==(i===2 ? 0 : r.actor))) throw conflict();
    return rows;
  }
  async function append(db:DbClient,r:Receipt,actions:string[]) {
    const notice = actions.length===3;
    await recordLegacyMutation(db,{adminId:notice ? 0 : r.actor,method:'POST',path:path(r.id),type:event,
      page:notice ? '接收短信套餐通知' : '申请短信套餐支付码',action:actions[actions.length-1]!});
    const rows = await events(db,r);
    if (rows.length!==actions.length || rows.some((row,i)=>row.action!==actions[i])) throw conflict();
    await check(db,r.revision);
  }
  function purchase(r:Receipt, quote:Quote) {
    const scope = hash('scope',account,quote.mealId)+':';
    const intent = scope+'intent:'+hash('request',endpoint,account,token,r.actor,r.id,r.revision,quote.mealId,r.num,r.price,quote.page);
    const exp = now()+86400, sig = signature(r,exp);
    const notify = endpoint+'?'+new URLSearchParams({id:r.id,rev:String(r.revision),exp:String(exp),sig});
    async function read(db:DbClient) {
      const rows = await events(db,r);
      if (rows[0]?.action!==intent || (rows[1] && !rows[1].action.startsWith(scope+'issued:')) ||
        (rows[2] && !/^notified:[a-f0-9]{64}:[a-f0-9]{64}$/u.test(rows[2].action))) throw conflict();
      return rows.length===3 ? 'notified' : rows.length===2 ? 'issued' : 'pending';
    }
    async function journal(db:DbClient, code?:Awaited<ReturnType<typeof requestCode>>) {
      await lock(db);
      await check(db,r.revision);
      const rows = await events(db,r);
      const [last] = await db.select().from(systemLog).where(and(eq(systemLog.type,event),like(systemLog.action,scope+'%')))
        .orderBy(desc(systemLog.id)).limit(1);
      if (!code) {
        // A client-side display timeout is not a provider expiry. Never
        // issue a second code on that basis when invalid was absent.
        const prior = last?.action.slice(scope.length).match(/^issued:(\d{10}):[a-f0-9]{64}:(?:-|[a-f0-9]{64})$/u);
        if (rows.length || (last && (!prior || Number(prior[1])>now()))) throw conflict();
        await append(db,r,[intent]);
      } else {
        if (rows.length!==1 || rows[0].action!==intent || rows[0].id!==last?.id || code.display_until<=now()) throw conflict();
        const deadline = code.invalid===undefined ? '-' : String(code.display_until);
        const issued = scope+'issued:'+deadline+':'+hash('proof',sig)+':'+code.orderHash;
        await append(db,r,[intent,issued]);
      }
    }
    async function requestCode() {
      const body = new FormData();
      for (const [name,value] of Object.entries({uid:account,token,payType:'weixin',mealId:String(quote.mealId),
        price:r.price,attach:String(r.actor),notify})) body.set(name,value);
      const abort = new AbortController(), timer = setTimeout(()=>abort.abort(),8000);
      try {
        const response = await fetch('https://sms.crmeb.net/api/sms/mealpay',
          {method:'POST',body,redirect:'manual',signal:abort.signal,cache:'no-store'});
        const envelope = await readOnePassEnvelope(response,262144);
        if (abort.signal.aborted || !envelope.data || typeof envelope.data!=='object' || Array.isArray(envelope.data)) throw invalid();
        const data = envelope.data as Record<string,unknown>;
        for (const obj of [envelope,data]) {
          if (('success' in obj && obj.success!==true) || ('price' in obj &&
            money(typeof obj.price==='number' ? String(obj.price) : obj.price)!==money(r.price))) throw invalid();
          for (const [k,v] of Object.entries({account,uid:account,sms_account:account,attach:r.actor,num:r.num,
            mealId:quote.mealId,payType:'weixin',notify}))
            if (k in obj && obj[k]!==v && obj[k]!==String(v)) throw invalid();
        }
        const code_url = codeImage(data.code_url);
        if ([sig,token,account,env.APP_KEY].some(secret=>code_url.includes(secret)) ||
          ('order_id' in data && (typeof data.order_id!=='string' || !order.test(data.order_id)))) throw invalid();
        return {code_url,...codeDeadline(data.invalid),orderHash:data.order_id ? hash('order',account,data.order_id) : '-'};
      } catch { throw new ApiException('取码结果未确认，请在短信平台核对原申请',502); }
      finally { clearTimeout(timer); }
    }
    return {read,journal,requestCode};
  }

  // The old driver supplies no signed settlement proof. This capability can
  // only mark an existing code as notified. It never credits an account.
  function notification(url:URL, data:Record<string,unknown>) {
    const {id,rev,exp,sig} = Object.fromEntries(url.searchParams);
    if (url.origin+url.pathname!==endpoint || url.searchParams.size!==4 || !id || !uuid.test(id) ||
      !rev || !/^(0|[1-9]\d{0,9})$/u.test(rev) || !exp || !/^\d{10}$/u.test(exp) || Number(exp)<=now() ||
      !sig || !/^[a-f0-9]{64}$/u.test(sig) || (data.status!==200 && data.status!=='200') ||
      typeof data.order_id!=='string' || !order.test(data.order_id)) throw invalid();
    const time = positive(data.pay_time);
    const r = {id,revision:Number(rev),actor:positive(data.attach),num:positive(data.num),price:money(typeof data.price==='number' ? String(data.price) : data.price)};
    if (!timingSafeEqual(Buffer.from(sig),Buffer.from(signature(r,Number(exp)))) || time>now()+60) throw invalid();
    const orderHash = hash('order',account,data.order_id);
    const notice = 'notified:'+orderHash+':'+hash('received',id,sig,time);
    return async (db:DbClient) => {
      await lock(db);
      await check(db,r.revision);
      const rows = await events(db,r);
      const [intent,issued,received] = rows;
      if (!intent || !issued || intent.addTime>time || now()>=Number(exp)) throw invalid();
      const [scope,status,until,proof,expected] = issued.action.split(':');
      if (status!=='issued' || !intent.action.startsWith(scope+':intent:') || proof!==hash('proof',sig) ||
        (expected!=='-' && expected!==orderHash) ||
        (until!=='-' && (!/^\d{10}$/u.test(until) || time>Number(until)))) throw invalid();
      if (received) {
        if (received.action!==notice) throw conflict();
        return;
      }
      const [prior] = await db.select({id:systemLog.id}).from(systemLog).where(and(eq(systemLog.type,event),
        like(systemLog.action,'notified:'+orderHash+':%'))).limit(1);
      if (prior) throw conflict();
      await append(db,r,[intent.action,issued.action,notice]);
    };
  }
  return {purchase,notification,check};
}
