import { createHmac } from 'node:crypto';
import { and, desc, eq, like, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { systemLog } from '@/models/schema';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { mealSelection, requestOnePassMealCode } from '@/services/waybill/OnePassAccount';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { readBoundedUtf8Text } from '@/utils/request-body';
import { jsonOk } from '@/utils/json';
import { waybillActor } from './AdminWaybillCatalogController';

const grant = 'serve_meal_code.manage';
const conflict = () => new HttpApiException('请核对已有取码申请，勿重复提交', 409, 409);

async function selection(request: Request) {
  const media = request.headers.get('content-type') ?? '';
  if (!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/iu.test(media))
    return mealSelection(await legacyWriteBody(request, 1024));
  const invalid = () => new ValidateException('套餐表单无效或字段重复');
  if (request.headers.has('content-encoding')) throw invalid();
  const raw = await readBoundedUtf8Text(request, 1024);
  if (raw.startsWith('?') || raw.split('&').length !== 5) throw invalid();
  try { decodeURIComponent(raw); } catch { throw invalid(); }
  const fields = new URLSearchParams(raw);
  if (new Set(fields.keys()).size !== 5) throw invalid();
  const positive = (key: string) => {
    const value = fields.get(key);
    if (!value || !/^[1-9]\d{0,15}$/u.test(value)) throw invalid();
    return Number(value);
  };
  return mealSelection({ ...Object.fromEntries(fields), meal_id: positive('meal_id'), num: positive('num') });
}

export async function issue(c: Context<AppHonoEnv>) {
  const actor = waybillActor(c), container = c.get('container'), request = c.req.raw;
  const id = request.headers.get('idempotency-key'), key = c.env.APP_KEY;
  if (!key || !id || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id) ||
    ['x-admin-id','x-division-id','x-user-id','x-original-method','x-http-method','x-http-method-override',
      'x-method-override','if-none-match','if-modified-since','range'].some(name => request.headers.has(name)))
    throw new ValidateException('请确认取码请求编号和身份');
  const choice = await selection(request);
  const { type, meal_id, price, num, pay_type } = choice;
  const target = ['onepass-meal', type, meal_id, num, price, pay_type, id].join(':');
  assertAdminConfirmation(request, 'X-Admin-Confirmed', target);
  const required = [grant, 'express.manage','waybill.manage','serve_meals.view','serve_account.view'];
  if (type === 'sms') required.push('sms_account.view','notification.manage');
  if (type === 'copy') required.push('product.manage','product_collect.manage');
  function authorize(live: AdminAuthorityLiveActor) {
    if (live.divisionId !== 0 || (live.level !== 0 && (live.legacyRuleIds.length || !required.every(k => live.keys.has(k)))))
      throw new AuthException('无权申请套餐支付码', ApiErrorCode.ERR_AUTH);
  }
  const check = () => adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    await assertAdminLegacyProductReadDeadline(db, actor);
    return null;
  }).catch(adminAuthorityWriteError);

  // A different UUID must not bypass an unresolved request for the same
  // account and package. No provider calls inside the journal transaction.
  const path = '/onepass/meal/' + id, event = 'onepass_meal_code';
  const digest = (values: unknown[]) => createHmac('sha256', key).update('cinashop.meal.v1\0')
    .update(JSON.stringify(values)).digest('hex');
  const journal = (account: string, until?: number) =>
    withAdminAuthorityWriteTx(container, actor, grant, async (db, live) => {
      authorize(live);
      const scope = digest([account, type === 'expr_query' ? 'query' : type, meal_id]) + ':';
      const intent = scope + 'intent:' + digest([account, target]);
      const issued = scope + 'issued:' + until;
      await db.execute(sql`LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      const events = () => db.select().from(systemLog).where(and(eq(systemLog.type, event), eq(systemLog.path, path)))
        .orderBy(systemLog.id).limit(3);
      const [last] = await db.select().from(systemLog).where(and(eq(systemLog.type, event),
        like(systemLog.action, scope + '%'))).orderBy(desc(systemLog.id)).limit(1);
      const rows = await events();
      const now = Math.floor(Date.now() / 1000);
      if (until === undefined) {
        if (rows.length || (last && (!/^issued:\d{10}$/u.test(last.action.slice(scope.length)) ||
          Number(last.action.slice(-10)) > now))) throw conflict();
      } else if (until <= now || rows.length !== 1 || last?.id !== rows[0].id || last.action !== intent ||
        last.adminId !== actor.id) throw conflict();
      const page = '申请一号通套餐支付码';
      await recordLegacyMutation(db, { adminId: actor.id, method: 'POST', path, type: event, page,
        action: until === undefined ? intent : issued });
      const after = await events();
      if (after.length !== rows.length + 1 || after[0].action !== intent || (until !== undefined && after[1].action !== issued) ||
        after.some(r => r.adminId !== actor.id || r.page !== page || r.storeId || r.merchantId || r.method !== 'POST'))
        throw conflict();
      await assertAdminLegacyProductReadDeadline(db, actor);
    });
  let reserved: string | undefined;
  const result = await requestOnePassMealCode(c.env, choice, check, async account => {
    await journal(account);
    reserved = account;
  });
  if (!reserved) throw conflict();
  await journal(reserved, result.display_until);
  return jsonOk(c, { request_id: id, ...result });
}
