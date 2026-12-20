import { projectAdminWaybillTemplateCatalog } from '@/services/admin/AdminMobileFulfillmentService';
import type { Env } from '@/env';
import { ApiException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import type { platformDumpDefaults } from './LegacyWaybillRead';
import { readOnePassEnvelope } from './OnePassUsage';

type Settings = Awaited<ReturnType<typeof platformDumpDefaults>>;
type Row = Record<string, unknown>;
type AccountEnv = Env & { CRMEB_ONEPASS_ACCOUNT?: string };
const root = 'https://sms.crmeb.net/api/';
const failed = () => new ApiException('一号通平台账号查询失败', 502);
function row(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw failed();
  return value as Row;
}

function count(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw failed();
  return value;
}

function open(value: unknown) {
  if (value !== 0 && value !== 1) throw failed();
  return value;
}

function mask(value: string) {
  return /^1[3-9]\d{9}$/u.test(value) ? value.slice(0, 3) + '****' + value.slice(-4) : '****' + value.slice(-4);
}

export function projectOnePassAccount(data: Row, account: string, key: string | undefined) {
  const { phone, consume } = data;
  if (typeof phone !== 'string' || (phone && !/^1[3-9]\d{9}$/u.test(phone)) ||
    typeof consume !== 'string' || !/^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$/u.test(consume)) throw failed();
  const quota = (source: unknown) => {
    const entry = row(source);
    checkOwner(entry, account, key);
    return { num: count(entry.num), surp: count(entry.surp), open: open(entry.open) };
  };
  const sms = row(data.sms), sign = sms.sign;
  if (typeof sign !== 'string' || sign.length > 128 || /[<>\p{Cc}\p{Cf}]|\d{11}/u.test(sign)) throw failed();
  return { account: mask(account), phone: phone ? mask(phone) : '', consume,
    sms: { ...quota(sms), sign }, query: quota(data.query), dump: quota(data.dump), copy: quota(data.copy) };
}

function checkOwner(source: Row, account: string, key: string | undefined) {
  if ((Object.hasOwn(source, 'account') && source.account !== account) ||
      (Object.hasOwn(source, 'access_key') && source.access_key !== key)) throw failed();
}

type MealType = 'sms' | 'expr_query' | 'query' | 'dump' | 'copy';

function meals(source: Row, type: MealType, account: string, key: string) {
  const { data, count: total } = source;
  if (!Array.isArray(data) || data.length > 500 || total !== data.length) throw failed();
  const seen = new Set<number>();
  const items = data.map(value => {
    const entry = row(value);
    checkOwner(entry, account, key);
    const id = count(entry.id), num = count(entry.num);
    const { title, price } = entry;
    if (!id || !num || seen.has(id) || entry.type !== type ||
      typeof title !== 'string' || !title || title !== title.trim() || [...title].length > 128 ||
      /[<>\p{Cc}\p{Cf}\p{Cs}]|1[3-9]\d{9}/u.test(title) || typeof price !== 'string' ||
      !/^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$/u.test(price)) throw failed();
    seen.add(id);
    return { id, title, price, num, type };
  });
  return { data: items, count: items.length };
}

export function readOnePassMeals(env: AccountEnv, params: URLSearchParams, authorize: () => Promise<null>) {
  const type = params.get('type');
  // The public manual names expr_query, while the SDK documents query.
  // Pass the chosen spelling unchanged and require matching rows.
  if (params.size !== 1 || (type !== 'sms' && type !== 'expr_query' && type !== 'query' && type !== 'dump' && type !== 'copy'))
    throw new ValidateException('一号通套餐类型无效');
  return readOnePassAccount(env, { type }, authorize);
}

export async function readOnePassAccount(env: AccountEnv, kind: 'account' | 'dump' | { type: MealType },
  authorize: () => Promise<Settings | null>) {
  return withPlatformSession(env, authorize, async ({ before, data, account, key, headers, request, recheck }) => {
    let output;
    if (typeof kind === 'object') {
      await recheck();
      const catalog = await request('meal/list', new URLSearchParams({ type: kind.type }), headers);
      output = meals(catalog, kind.type, account, key);
    } else {
      const dump = row(data.dump);
      checkOwner(dump, account, key);
      output = kind === 'dump' ? { isOpen: open(dump.open) === 1 && before?.configured === true }
        : projectOnePassAccount(data, account, key);
    }
    return output;
  });
}

type Session = {
  before: Settings | null;
  data: Row;
  account: string;
  key: string;
  headers: Record<string, string>;
  signal: AbortSignal;
  request: (path: 'v2/user/info' | 'meal/list', body: URLSearchParams, headers: Record<string, string>) => Promise<Row>;
  recheck: () => Promise<void>;
};

// Authenticate once, verify the configured account and bound every call by
// the same deadline. Never expose provider credentials to the controller.
async function withPlatformSession<T>(env: AccountEnv, authorize: () => Promise<Settings | null>,
  run: (session: Session) => Promise<T>) {
  const before = await authorize();
  const { CRMEB_ONEPASS_ACCESS_KEY: key, CRMEB_ONEPASS_SECRET_KEY: secret, CRMEB_ONEPASS_ACCOUNT: account } = env;
  if (typeof key !== 'string' || !/^[!-~]{1,512}$/u.test(key) || typeof secret !== 'string' ||
    !/^[!-~]{1,512}$/u.test(secret) || typeof account !== 'string' || !/^[a-zA-Z0-9_.@-]{5,64}$/u.test(account))
    throw new ServiceUnavailableException('一号通平台账号未配置');
  async function recheck() {
    const current = await authorize();
    if (JSON.stringify(current) !== JSON.stringify(before))
      throw new HttpApiException('电子面单设置已变化，请重新查询', 409, 409);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  async function request(path: 'v2/user/login' | 'v2/user/info' | 'meal/list', body: URLSearchParams, headers: Record<string, string>) {
    try {
      const response = await fetch(root + path, { method: 'POST', body, headers, redirect: 'manual', signal: controller.signal });
      const envelope = await readOnePassEnvelope(response, path === 'meal/list' ? 262144 : 16384);
      const data = row(envelope.data);
      checkOwner(envelope, account!, key!);
      checkOwner(data, account!, key!);
      return data;
    } catch { throw failed(); }
  }
  try {
    const form = new URLSearchParams({ access_key: key, secret_key: secret });
    const login = await request('v2/user/login', form, {});
    const token = login.access_token;
    if (typeof token !== 'string' || !/^[!-~]{1,2000}$/u.test(token)) throw failed();
    await recheck();
    const data = await request('v2/user/info', new URLSearchParams(), { Authorization: 'Bearer-' + token });
    if (data.account !== account) throw failed();
    const output = await run({ before, data, account, key, headers: { Authorization: 'Bearer-' + token },
      signal: controller.signal, request, recheck });
    if (typeof output !== 'boolean') {
      const serialized = JSON.stringify(output);
      if ([account, key, secret, token].some(value => serialized.includes(JSON.stringify(value).slice(1, -1)))) throw failed();
    }
    await recheck();
    return output;
  } finally { clearTimeout(timer); }
}

export async function activateOnePassService(env: AccountEnv, target: 'query' | 'copy' | { com:string; template:string }, authorize: () => Promise<null>,
  journal: (account: string, active: boolean, afterRequest: boolean) => Promise<boolean>) {
  await withPlatformSession(env, authorize, async ({ data, account, key, headers, signal, request, recheck }) => {
    const service = typeof target === 'string' ? target : 'dump';
    if (typeof target !== 'string') {
      // This action always specifies a cloud printer. Bind the template to
      // the same authenticated session, not to a previous local printer.
      await recheck();
      const url = new URL('v2/expr_dump/temp', root);
      url.searchParams.set('com',target.com);
      let valid = false;
      try {
        const response = await fetch(url,{ method:'GET', redirect:'manual', signal, headers });
        const envelope = await readOnePassEnvelope(response, 32768);
        const source = envelope.data;
        const list = Array.isArray(source) ? source : row(source).data;
        if (!Array.isArray(list) || list.length > 100) throw failed();
        const ids = new Set<string>();
        for (const value of [envelope,...(Array.isArray(source) ? [] : [source]),...list]) {
          const item = row(value);
          checkOwner(item,account,key);
          if ((Object.hasOwn(item,'com') && item.com !== target.com) ||
            (Object.hasOwn(item,'temp_id') && Object.hasOwn(item,'tempId') && item.temp_id !== item.tempId)) throw failed();
        }
        for (const item of projectAdminWaybillTemplateCatalog(source).data) {
          if (!/^[A-Za-z0-9_.:-]{1,255}$/u.test(item.temp_id) || ids.has(item.temp_id)) throw failed();
          ids.add(item.temp_id);
        }
        valid = ids.has(target.template);
      } catch { throw new ApiException('无法核实一号通面单模板',502); }
      if (!valid) throw new ValidateException('模板不属于当前快递公司');
    }
    const active = (profile: Row) => {
      if (profile.account !== account) throw failed();
      const entry = row(profile[service]);
      checkOwner(entry, account, key);
      return open(entry.open) === 1;
    };
    if (signal.aborted) throw failed();
    if (!await journal(account, active(data), false)) return true;
    const uncertain = () => new ApiException('未确认一号通开通结果，请核对服务状态，勿重复提交', 502);
    try {
      if (signal.aborted) throw failed();
      const path = service === 'copy' ? 'v2/copy/open' : 'v2/expr/open';
      const response = await fetch(root + path, { method: 'POST', body: new URLSearchParams(), headers, signal, redirect: 'manual' });
      const result = await readOnePassEnvelope(response, 16384);
      const parts = [result], payload = result.data;
      if (payload != null && payload !== true && !(Array.isArray(payload) && !payload.length)) parts.push(row(payload));
      for (const part of parts) {
        checkOwner(part, account, key);
        if (Object.hasOwn(part, 'success') && part.success !== true) throw failed();
      }
    } catch { throw uncertain(); }
    await recheck();
    const profile = await request('v2/user/info', new URLSearchParams(), headers).catch(() => { throw uncertain(); });
    if (signal.aborted || !active(profile)) throw uncertain();
    await journal(account, true, true);
    return true;
  });
}
