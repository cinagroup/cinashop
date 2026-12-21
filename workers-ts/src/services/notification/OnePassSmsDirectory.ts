import { readOnePassEnvelope } from '@/services/waybill/OnePassUsage';
import { parseLevelActivationJson as parseUniqueJson } from '@/services/admin/AdminLevelActivationInput';
import type { Env } from '@/env';
import { ApiException, ServiceUnavailableException } from '@/utils/errors';

// This is the legacy platform SMS account. Never fall back to the shipping
// application or the verification-code sender. Callers cannot supply an account.
export type SmsDirectoryEnv = Env & {
  CRMEB_ONEPASS_SMS_ACCESS_KEY?: string;
  CRMEB_ONEPASS_SMS_SECRET_KEY?: string;
  CRMEB_ONEPASS_SMS_ACCOUNT?: string;
};
export type SmsPage = { page: number; limit: number; type?: number };
type SmsList = { kind: 'templates' | 'notificationTemplates' | 'applications' } & SmsPage;
export type SmsLookup = { kind: 'account' | 'quota' | 'login' } | SmsList;

const base = 'https://sms.crmeb.net/api/v2/';
const bad = () => new ApiException('一号通短信查询失败，请稍后重试', 502);
type Row = Record<string, unknown>;
function object(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad();
  return value as Row;
}
function integer(value: unknown, max = Number.MAX_SAFE_INTEGER, min = 0) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) throw bad();
  return value;
}
function field(value: unknown, limit: number, required = false) {
  if (!required && value == null) return '';
  if (typeof value !== 'string' || [...value].length > limit || (required && !value.trim())
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Cf}]/u.test(value)) throw bad();
  return value;
}
function identifier(value: unknown) {
  const id = field(value, 128);
  if (id && !/^[a-zA-Z0-9_.:-]+$/u.test(id)) throw bad();
  return id;
}

// Login and template lookups are scoped to an application. An SMS account
// is a separate identifier, sent only for account data and applications.
function checkAccountEcho(source: Row, account: string) {
  if (Object.hasOwn(source, 'account') && source.account !== account) throw bad();
}

// Only the three read operations and application authentication can be called.
// Do not follow redirects with credentials or log provider messages.
async function post(path: 'user/login' | 'sms_v2/info' | 'sms_v2/temps' | 'sms_v2/applys',
  body: FormData | string, signal: AbortSignal, binding: { key: string; token?: string; account?: string }): Promise<Row> {
  const { key, token, account } = binding;
  const response = await fetch(base + path, { method: 'POST', signal, redirect: 'manual', body,
    headers: token ? { Authorization: 'Bearer-' + token, 'Content-Type': 'application/json' } : {} });
  const cap = path === 'user/login' || path === 'sms_v2/info' ? 16384 : 1048576;
  if (!response.ok || response.redirected || !response.body || Number(response.headers.get('content-length')) > cap) {
    void response.body?.cancel().catch(() => undefined);
    throw bad();
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal:true, ignoreBOM:false });
  let bytes = 0, json = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > cap) throw bad();
      json += decoder.decode(value, { stream:true });
    }
  } catch {
    void reader.cancel().catch(() => undefined);
    throw bad();
  } finally { reader.releaseLock(); }
  const result = object(parseUniqueJson(json + decoder.decode()));
  if (result.status !== 200) throw bad();
  const data = object(result.data);
  for (const part of [result, data]) {
    if (Object.hasOwn(part, 'access_key') && part.access_key !== key) throw bad();
    if (account !== undefined) checkAccountEcho(part, account);
  }
  return data;
}

function projectPage(source: Row, input: SmsList, account: string) {
  const { page, limit, kind } = input;
  const count = integer(source.count);
  if (!Array.isArray(source.data) || source.data.length !== Math.max(0, Math.min(count - (page - 1) * limit, limit)))
    throw bad();
  const seen = new Set<number>();
  const data = source.data.map(value => {
    const row = object(value);
    const id = integer(row.id, Number.MAX_SAFE_INTEGER, 1);
    if (seen.has(id)) throw bad();
    seen.add(id);
    // ServeServices also labels historical marketing templates with type 30.
    const temp_type = kind !== 'applications' && row.temp_type === 30 ? 30 : integer(row.temp_type, 3, 1);
    if (input.type && (temp_type === 30 ? 3 : temp_type) !== input.type) throw bad();
    const status = integer(row.status, kind === 'applications' ? 2 : 4);
    const common = { id, title:field(row.title, 128, true), content:field(row.content, 4096, true),
      temp_type, status, mark:field(row.mark, 1024) };
    if (kind !== 'applications') {
      const temp_id = identifier(row.temp_id);
      if (status === 1 && !temp_id) throw bad();
      const template = { ...common, temp_id, templateid:temp_id,
        type:temp_type === 1 ? '验证码' : temp_type === 2 ? '通知' : '营销短信' };
      // Pending applications can also lack an ID. Require the template timestamp
      // even when the notification client does not receive channel metadata.
      const created_at = field(row.created_at, 48, true);
      if (kind === 'notificationTemplates') return template;
      return { ...template, plat:field(row.plat, 64), created_at };
    }
    checkAccountEcho(row, account);
    if (![0,2,3].includes(integer(row.sign_type, 3))) throw bad();
    const linked = row.templ == null ? null : object(row.templ);
    if (linked) checkAccountEcho(linked, account);
    if (linked && (linked.apply_id !== id || !identifier(linked.temp_id))) throw bad();
    return { ...common, add_time:field(row.add_time, 48, true), sign_type:row.sign_type,
      templ:linked ? { apply_id:id, temp_id:identifier(linked.temp_id) } : null };
  });
  return { count, data, page, limit };
}

export function smsCredentials(env: SmsDirectoryEnv) {
  const key = env.CRMEB_ONEPASS_SMS_ACCESS_KEY, secret = env.CRMEB_ONEPASS_SMS_SECRET_KEY;
  const account = env.CRMEB_ONEPASS_SMS_ACCOUNT;
  if (typeof key !== 'string' || !/^[!-~]{1,512}$/u.test(key) || typeof secret !== 'string'
    || !/^[!-~]{1,512}$/u.test(secret) || typeof account !== 'string' || !/^1[3-9][0-9]{9}$/u.test(account))
    throw new ServiceUnavailableException('平台短信目录未配置');
  return { key, secret, account };
}

export async function readOnePassSms(env: SmsDirectoryEnv, input: SmsLookup, authorize?:()=>Promise<unknown>) {
  // A missing connection is distinguishable from a broken one. No fallback
  // to shipping or SMS delivery credentials, and no saved provider session.
  if (input.kind === 'login' && [env.CRMEB_ONEPASS_SMS_ACCESS_KEY, env.CRMEB_ONEPASS_SMS_SECRET_KEY,
    env.CRMEB_ONEPASS_SMS_ACCOUNT].every(value=>value === undefined || value === ''))
    return { is_login:false };
  const { key, secret, account } = smsCredentials(env);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const form = new FormData();
    form.set('access_key', key);
    form.set('secret_key', secret);
    const auth = await post('user/login', form, controller.signal, { key, account }).catch(()=>{ throw bad(); });
    const token = auth.access_token;
    if (typeof token !== 'string' || !/^[!-~]{1,2000}$/u.test(token)) throw bad();
    await authorize?.();
    if (controller.signal.aborted) throw bad();
    // A provider failure can echo input data inside an otherwise valid text field.
    const protect = <T>(data: T): T => {
      const serialized = JSON.stringify(data);
      for (const value of [account, key, secret, token])
        if (serialized.includes(JSON.stringify(value).slice(1, -1))) throw bad();
      return data;
    };
    const query = (path: 'info'|'temps'|'applys', params: Row) =>
      post(`sms_v2/${path}`, JSON.stringify(params), controller.signal, path === 'temps' ? { key, token } : { key, token, account })
        .catch(()=>{ throw bad(); });
    if ('page' in input) {
      const params = { page:input.page, limit:input.limit, temp_type:input.type };
      const result = input.kind === 'applications' ? await query('applys', { ...params, account }) : await query('temps', params);
      return protect(projectPage(result, input, account));
    }
    const result = await query('info', { account });
    if (result.account !== account) throw bad();
    const status = integer(result.status, 1);
    // The scoped token authenticated and the SMS account was read back.
    // Quota, signature review and delivery readiness are separate concerns.
    if (input.kind === 'login') return { is_login:true };
    const surp = integer(result.surp);
    if (input.kind === 'quota') return protect({ number:surp });
    return protect({ status, account:account.slice(0,3) + '****' + account.slice(-4), num:integer(result.num), surp,
      sign_status:integer(result.sign_status, 1), sign:field(result.sign, 128) });
  } finally { clearTimeout(timeout); }
}

// Dedicated application transport. The token stays in this closure. Claim the
// durable operation only after verifying the selected SMS account is active.
export async function submitOnePassTemplate(env: SmsDirectoryEnv, draft: { title: string; content: string; type: number },
  authorize: () => Promise<void>, claim: () => Promise<boolean>) {
  const { key, secret, account } = smsCredentials(env);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const form = new FormData();
    form.set('access_key', key);
    form.set('secret_key', secret);
    const login = await post('user/login', form, controller.signal, { key, account }).catch(() => { throw bad(); });
    const token = login.access_token;
    if (typeof token !== 'string' || !/^[!-~]{1,2000}$/u.test(token)) throw bad();
    await authorize();
    const profile = await post('sms_v2/info', JSON.stringify({ account }), controller.signal, { key, token, account })
      .catch(() => { throw bad(); });
    if (profile.account !== account || profile.status !== 1 || controller.signal.aborted) throw bad();
    if (!await claim()) return false;
    const request = new URLSearchParams({ title: draft.title, content: draft.content, type: String(draft.type) });
    try {
      if (controller.signal.aborted) throw bad();
      const response = await fetch(base + 'sms_v2/apply', { method: 'POST', redirect: 'manual', signal: controller.signal,
        headers: { Authorization: 'Bearer-' + token }, body: request });
      const result = await readOnePassEnvelope(response, 16384);
      const data = result.data;
      // The SDK signals acceptance by status. It can return an empty data
      // array or no data; never expose an arbitrary provider result or message.
      const parts = [result];
      if (data != null && data !== true && !(Array.isArray(data) && data.length === 0)) parts.push(object(data));
      for (const part of parts) {
        checkAccountEcho(part, account);
        if (Object.hasOwn(part, 'access_key') && part.access_key !== key) throw bad();
        if (Object.hasOwn(part, 'success') && part.success !== true) throw bad();
      }
    } catch {
      throw new ApiException('模板申请结果待核对，请查询一号通申请记录，勿重复提交', 502);
    }
    return true;
  } finally { clearTimeout(timer); }
}
