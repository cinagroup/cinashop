import { activationType, checkOtherActivation, targetDigest } from '@/services/admin/OnePassActivationJournal';
import { and, asc, eq, or, sql } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { systemLog } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { requireInteractiveCatalogRequest } from '@/services/waybill/LegacyWaybillRead';
import { activateOnePassService } from '@/services/waybill/OnePassAccount';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { waybillActor } from './AdminWaybillCatalogController';

const grant = 'serve_open.manage';
const conflict = () => new HttpApiException('请核对原开通记录和请求编号', 409, 409);
const pending = () => new HttpApiException('尚未确认服务已开通，请核对一号通状态，勿重复提交', 409, 409);

// Hono also dispatches HEAD to GET handlers. Reject it before auth can
// convert an unsupported method into an HTTP 200 business-error envelope.
export const getOnly: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Referrer-Policy', 'no-referrer');
  if (c.req.method !== 'GET') { c.header('Allow', 'GET'); return c.body(null, 405); }
  await next();
};

export async function open(c: Context<AppHonoEnv>) {
  const request = c.req.raw, url = new URL(request.url), h = request.headers;
  requireInteractiveCatalogRequest(request);
  const id = h.get('idempotency-key');
  const raw = url.searchParams.get('type') ?? '0';
  const name = raw === '0' ? 'query' : 'copy';
  if (!c.env.APP_KEY || !id || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id) ||
    (raw !== '0' && raw !== '1') || (url.search !== '' && url.search !== '?type=' + raw) || request.url.includes('#') ||
    (h.has('origin') && h.get('origin') !== url.origin) || h.get('x-admin-confirmed') !== 'onepass-open-' + name ||
    ['content-encoding','x-admin-id','x-division-id','x-user-id','x-original-method','x-http-method',
      'x-http-method-override','x-method-override','if-none-match','if-modified-since','range'].some(key => h.has(key)))
    throw new ValidateException('请确认要开通的一号通服务');

  const container = c.get('container'), actor = waybillActor(c);
  const required = [grant, 'waybill.manage','express.manage'];
  if (name === 'copy') required.push('product.manage','product_collect.manage');
  function authorize(live: AdminAuthorityLiveActor) {
    if (live.divisionId !== 0 || (live.level !== 0 && !required.every(key => live.keys.has(key))))
      throw new AuthException('无权开通该服务', ApiErrorCode.ERR_AUTH);
  }
  const check = () => adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    await assertAdminLegacyProductReadDeadline(db, actor);
    return null;
  }).catch(adminAuthorityWriteError);

  // Only a readback of the bound service can complete a prior intent. Never
  // turn a missing or ambiguous provider response into another activation.
  const journal = (account: string, active: boolean, afterRequest: boolean) =>
    withAdminAuthorityWriteTx(container, actor, grant, async (db, live) => {
      authorize(live);
      const digest = targetDigest(c.env.APP_KEY, account, name);
      const path = '/onepass/open/' + id, type = activationType;
      const intent = 'intent:' + digest, verified = 'verified:' + digest;
      await db.execute(sql`LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      async function state() {
        const rows = await db.select().from(systemLog).where(and(eq(systemLog.type, type),
          or(eq(systemLog.path, path), eq(systemLog.action, intent), eq(systemLog.action, verified))))
          .orderBy(asc(systemLog.id)).limit(3);
        if (rows.length > 2 || rows.some(row => row.path !== path || row.adminId !== actor.id || row.storeId ||
          row.merchantId || row.method !== 'GET') || (rows.length && rows[0].action !== intent) ||
          (rows.length === 2 && rows[1].action !== verified)) throw conflict();
        return rows.length;
      }
      const count = await state();
      if (count === 2) {
        if (!active) throw conflict();
        await assertAdminLegacyProductReadDeadline(db, actor);
        return false;
      }
      if (afterRequest && count !== 1) throw conflict();
      if (count === 1 && !active) throw pending();
      const save = (action: string) => recordLegacyMutation(db, { adminId: actor.id, method: 'GET', path, type,
        page: name === 'copy' ? '开通一号通商品复制' : '开通一号通物流服务', action });
      if (!active && name === 'query') await checkOtherActivation(db,c.env.APP_KEY,account,name);
      if (count === 0) await save(intent);
      if (active) await save(verified);
      if (await state() !== (active ? 2 : 1)) throw conflict();
      await assertAdminLegacyProductReadDeadline(db, actor);
      return !active;
    });
  await activateOnePassService(c.env, name, check, journal);
  return jsonOk(c, { request_id: id, type: Number(raw), isOpen: true }, '开通成功');
}
