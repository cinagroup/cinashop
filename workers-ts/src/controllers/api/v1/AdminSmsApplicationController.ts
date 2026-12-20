import { createHmac } from 'node:crypto';
import { and, asc, eq, or, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { systemLog } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { recordLegacyMutation } from '@/services/admin/AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { smsSession } from '@/services/notification/SmsConnection';
import { smsCredentials, submitOnePassTemplate } from '@/services/notification/OnePassSmsDirectory';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

type C = Context<AppHonoEnv>;
const invalid = () => new ValidateException('短信模板申请参数无效');
const conflict = () => new HttpApiException('请核对原模板申请与请求编号，勿重复提交', 409, 409);
const pending = () => new HttpApiException('申请结果待核对，请查询一号通申请记录，勿重复提交', 409, 409);

async function parse(request: Request) {
  const headers = request.headers;
  if (/[?#]/u.test(request.url) || (headers.has('origin') && headers.get('origin') !== new URL(request.url).origin)
    || (headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin'
    || (headers.get('sec-fetch-dest') ?? 'empty') !== 'empty'
    || ['x-tenant-id','x-supplier-id','x-store-id','x-admin-id','x-merchant-id','x-http-method-override','x-http-method',
      'x-method-override','x-original-method','purpose','sec-purpose','x-purpose','x-moz','content-encoding']
      .some(name => headers.has(name))) throw invalid();
  const id = headers.get('idempotency-key');
  if (!id || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id)) throw invalid();
  let data: Record<string, unknown>;
  if (/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/iu.test(headers.get('content-type') ?? '')) {
    const raw = await readBoundedUtf8Text(request, 8192);
    try { decodeURIComponent(raw); } catch { throw invalid(); }
    const params = new URLSearchParams(raw);
    if (params.size !== 3 || raw.split('&').length !== 3) throw invalid();
    data = Object.fromEntries(params);
  } else data = await legacyWriteBody(request, 8192);
  const { title, content, type } = data;
  if (Object.keys(data).length !== 3 || typeof title !== 'string' || typeof content !== 'string' ||
    !title.trim() || !content.trim() || title.trim() !== title || content.trim() !== content ||
    [...title].length > 64 || [...content].length > 500 || /[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(title + content)
    || ![1,2,3,'1','2','3'].some(value => type === value)) throw invalid();
  return { id, draft: { title, content, type: Number(type) } };
}

// Both PHP actions reach one provider operation. A committed intent survives
// an interrupted request, even if the client retries via the other action.
async function apply(c: C, grant: string) {
  c.header('Referrer-Policy','no-referrer');
  const { id, draft } = await parse(c.req.raw);
  const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '', expiresAt:c.get('socketTokenExp') ?? 0 };
  const container = c.get('container');
  const authorize = (live: AdminAuthorityLiveActor) => {
    if (live.divisionId !== 0 || (live.level !== 0 &&
        ![grant, 'notification.manage', 'sms_application_form.view', 'sms_applications.view'].every(k => live.keys.has(k))))
      throw new AuthException('无权申请平台短信模板', ApiErrorCode.ERR_AUTH);
  };
  const session = smsSession(c.env);
  const check = () => adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    await session(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
  }).catch(adminAuthorityWriteError);
  const receipt = () => {
    const { account } = smsCredentials(c.env);
    if (!c.env.APP_KEY) throw new ServiceUnavailableException('模板申请回执不可用');
    const digest = createHmac('sha256', c.env.APP_KEY).update('cinashop.sms.application.v1\0')
      .update(JSON.stringify([account, draft])).digest('hex');
    return { intent: 'intent:' + digest, accepted: 'accepted:' + digest };
  };
  const path = '/sms/application/' + id;
  const type = 'sms_template_apply';
  async function state(db: DbClient) {
    await session(db);
    const { intent, accepted } = receipt();
    const rows = await db.select().from(systemLog).where(and(eq(systemLog.type, type),
      or(eq(systemLog.path, path), eq(systemLog.action, intent), eq(systemLog.action, accepted))))
      .orderBy(asc(systemLog.id)).limit(3);
    if (!rows.length) return 'new';
    if (rows.length > 2 || rows.some(row => row.path !== path || row.adminId !== actor.id || row.storeId ||
      row.merchantId || row.method !== 'POST') || rows[0].action !== intent) throw conflict();
    if (rows.length === 1) return 'pending';
    if (rows[1].action !== accepted) throw conflict();
    return 'accepted';
  }

  const journal = (stage: 'claim' | 'ack') => withAdminAuthorityWriteTx(container, actor, grant, async (db, live) => {
    authorize(live);
    await db.execute(sql`LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const previous = await state(db);
    if (stage === 'claim' && previous === 'accepted') return false;
    if (stage === 'claim' && previous === 'pending') throw pending();
    if (stage === 'ack' && previous !== 'pending') throw conflict();
    const { intent, accepted } = receipt();
    await recordLegacyMutation(db, { adminId: actor.id, path, type, method: 'POST',
      page: grant === 'sms_template_apply.manage' ? '通知短信模板申请' : '一号通短信模板申请',
      action: stage === 'claim' ? intent : accepted });
    if (await state(db) !== (stage === 'claim' ? 'pending' : 'accepted')) throw conflict();
    await assertAdminLegacyProductReadDeadline(db, actor);
    return true;
  });
  const prior = await adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    const result = await state(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
  if (prior === 'pending') throw pending();
  if (prior === 'new' && await submitOnePassTemplate(c.env, draft, check, () => journal('claim'))) await journal('ack');
  return jsonOk(c, { request_id: id, submitted: true }, '申请成功');
}

export const notification = (c: C) => apply(c, 'sms_template_apply.manage');
export const service = (c: C) => apply(c, 'serve_sms_apply.manage');
