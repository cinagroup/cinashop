import type { Env } from '@/env';
import { ApiException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import type { platformDumpDefaults } from './LegacyWaybillRead';
import { readOnePassEnvelope } from './OnePassUsage';

type Settings = Awaited<ReturnType<typeof platformDumpDefaults>>;
type Row = Record<string, unknown>;
type AccountEnv = Env & { CRMEB_ONEPASS_ACCOUNT?: string };
const root = 'https://sms.crmeb.net/api/v2/';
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

function project(data: Row, account: string, key: string) {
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

function checkOwner(source: Row, account: string, key: string) {
  if ((Object.hasOwn(source, 'account') && source.account !== account) ||
      (Object.hasOwn(source, 'access_key') && source.access_key !== key)) throw failed();
}

// Token and account reads share a deadline. No credentials, sender data or
// provider-supplied text are sent to another origin, logged or persisted.
export async function readOnePassAccount(env: AccountEnv, kind: 'account' | 'dump',
  authorize: () => Promise<Settings | null>) {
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
  async function request(path: 'user/login' | 'user/info', body: URLSearchParams, headers: Record<string, string>) {
    try {
      const response = await fetch(root + path, { method: 'POST', body, headers, redirect: 'manual', signal: controller.signal });
      const envelope = await readOnePassEnvelope(response, 16384);
      const data = row(envelope.data);
      checkOwner(envelope, account!, key!);
      checkOwner(data, account!, key!);
      return data;
    } catch { throw failed(); }
  }
  try {
    const form = new URLSearchParams({ access_key: key, secret_key: secret });
    const login = await request('user/login', form, {});
    const token = login.access_token;
    if (typeof token !== 'string' || !/^[!-~]{1,2000}$/u.test(token)) throw failed();
    await recheck();
    const data = await request('user/info', new URLSearchParams(), { Authorization: 'Bearer-' + token });
    if (data.account !== account) throw failed();
    const dump = row(data.dump);
    checkOwner(dump, account, key);
    const output = kind === 'dump' ? { isOpen: open(dump.open) === 1 && before?.configured === true }
      : project(data, account, key);
    const serialized = JSON.stringify(output);
    if ([account, key, secret, token].some(value => serialized.includes(JSON.stringify(value).slice(1, -1)))) throw failed();
    await recheck();
    return output;
  } finally { clearTimeout(timer); }
}
