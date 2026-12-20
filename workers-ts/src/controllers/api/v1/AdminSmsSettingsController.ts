import { createHmac } from 'node:crypto';
import { and, asc, desc, eq, like, sql } from 'drizzle-orm';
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
import { smsCredentials } from '@/services/notification/OnePassSmsDirectory';
import { changeSmsSettings } from '@/services/notification/OnePassSmsSettings';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

type C = Context<AppHonoEnv>;
type Kind = 'open' | 'sign';
const invalid = () => new ValidateException('请核对短信设置和操作确认信息');
const conflict = () => new HttpApiException('短信设置有待核对的变更或请求编号冲突', 409, 409);

async function fields(req: Request) {
  if (!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/iu.test(req.headers.get('content-type') ?? ''))
    return legacyWriteBody(req, 2048);
  const raw = await readBoundedUtf8Text(req, 2048);
  try { decodeURIComponent(raw); } catch { throw invalid(); }
  const params = new URLSearchParams(raw);
  if (new Set(params.keys()).size !== raw.split('&').length) throw invalid();
  return Object.fromEntries(params);
}

async function parse(req: Request, kind: Kind) {
  const h = req.headers, url = new URL(req.url);
  const id = h.get('idempotency-key'), confirm = h.get('x-admin-confirmed');
  const verifyOnly = confirm === 'sms-' + kind + '-check';
  if (!id || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id) ||
    (!verifyOnly && confirm !== 'sms-' + kind) || req.url.includes('#') ||
    (h.has('origin') && h.get('origin') !== url.origin) ||
    (h.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin' || (h.get('sec-fetch-dest') ?? 'empty') !== 'empty' ||
    ['x-admin-id','x-tenant-id','x-store-id','x-division-id','x-user-id','x-supplier-id','x-merchant-id',
      'x-method-override','x-http-method-override','x-original-method','x-http-method','content-encoding',
      'purpose','sec-purpose','x-purpose','x-moz','if-none-match','if-modified-since','range'].some(key => h.has(key))) throw invalid();
  if (kind === 'open' ? req.method !== 'GET' || !/^\?sign=[^&]+$/u.test(url.search) :
    req.method !== 'PUT' || req.url.includes('?')) throw invalid();
  const data: Record<string,unknown> = kind === 'open' ? { sign: url.searchParams.get('sign') } : await fields(req);
  const { sign, phone, code } = data;
  if (typeof sign !== 'string' || sign.trim() !== sign || !/^[\p{L}\p{N} ()（）·_-]{2,32}$/u.test(sign) ||
    !/\p{L}/u.test(sign) || /1[3-9]\d{9}/u.test(sign)) throw invalid();
  if (kind === 'sign' && !verifyOnly) {
    if (Object.keys(data).length !== 3 || typeof phone !== 'string' || !/^1[3-9]\d{9}$/u.test(phone) ||
      typeof code !== 'string' || !/^\d{4,8}$/u.test(code)) throw invalid();
    return { id, verifyOnly, change: { kind, sign, phone, code } as const };
  }
  if (Object.keys(data).length !== 1) throw invalid();
  return { id, verifyOnly, change: { kind, sign } as const };
}

async function run(c: C, kind: Kind) {
  c.header('Referrer-Policy', 'no-referrer');
  const { id, verifyOnly, change } = await parse(c.req.raw, kind);
  const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '', expiresAt:c.get('socketTokenExp') ?? 0 };
  const container = c.get('container'), grant = kind === 'open' ? 'serve_sms_open.manage' : 'serve_sms_sign.manage';
  const authorize = (live: AdminAuthorityLiveActor) => {
    if (live.divisionId !== 0 || (live.level !== 0 &&
      ![grant, 'notification.manage', 'sms_account.view'].every(key => live.keys.has(key))))
      throw new AuthException('无权变更平台短信设置', ApiErrorCode.ERR_AUTH);
  };
  const session = smsSession(c.env);
  const read = <T>(fn: (db: DbClient) => Promise<T>) => adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    await session(db);
    const result = await fn(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);

  const method = c.req.method, type = 'onepass_sms_settings', path = '/onepass/sms/' + id;
  // Lock the account across both endpoints, including different signatures.
  // The OTP is transient and must never enter a log record or its digest.
  const initial = await read(async db => {
    const { account } = smsCredentials(c.env);
    if (!c.env.APP_KEY) throw invalid();
    const digest = (parts: string[]) => createHmac('sha256',c.env.APP_KEY)
      .update('cinashop.sms.settings.v1\0').update(JSON.stringify(parts)).digest('hex');
    const scope = digest([account]) + ':', target = digest([account,kind,change.sign]);
    const intent = scope + 'intent:' + target, verified = scope + 'verified:' + target;
    const state = async (tx: DbClient) => {
      const rows = await tx.select().from(systemLog).where(and(eq(systemLog.type,type),eq(systemLog.path,path)))
        .orderBy(asc(systemLog.id)).limit(3);
      const [last] = await tx.select().from(systemLog).where(and(eq(systemLog.type,type),like(systemLog.action,scope + '%')))
        .orderBy(desc(systemLog.id)).limit(1);
      if (rows.length > 2 || rows.some(row => row.method !== method || row.adminId !== actor.id || row.storeId || row.merchantId) ||
        (rows.length && (rows[0].action !== intent || last?.id !== rows.at(-1)?.id)) ||
        (rows.length === 2 && rows[1].action !== verified) ||
        (!rows.length && last && !last.action.startsWith(scope + 'verified:'))) throw conflict();
      return { count: rows.length, revision: last?.id ?? 0 };
    };
    const before = await state(db);
    if (verifyOnly && !before.count) throw new HttpApiException('未找到该请求的提交记录', 412, 412);
    return { state, before, intent, verified };
  });
  const { state, before, intent, verified } = initial;
  const reconcile = verifyOnly || before.count > 0;
  let claimed = false;
  const journal = (stage: 'claim' | 'verify') => withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    await tx.execute(sql`LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    await session(tx);
    const current = await state(tx);
    if (stage === 'claim' && (reconcile || current.count !== 0 || current.revision !== before.revision)) throw conflict();
    if (claimed && !current.count) throw conflict();
    if (!claimed && current.revision !== before.revision) throw conflict();
    const save = (action: string) => recordLegacyMutation(tx, { adminId:actor.id, method, type, path, action,
      page: kind === 'open' ? '一号通短信开通' : '一号通短信签名变更' });
    if (!current.count) await save(intent);
    if (stage === 'verify' && current.count < 2) await save(verified);
    if ((await state(tx)).count !== (stage === 'claim' ? 1 : 2)) throw conflict();
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return true;
  });

  const result = await changeSmsSettings(c.env, change, reconcile, () => read(async () => undefined),
    async () => { claimed = await journal('claim'); return claimed; }, async () => { await journal('verify'); });
  return jsonOk(c, { request_id:id, ...result }, result.sign_status === 1 ? '签名已审核通过' : '签名审核中');
}

export const open = (c: C) => run(c,'open');
export const sign = (c: C) => run(c,'sign');
