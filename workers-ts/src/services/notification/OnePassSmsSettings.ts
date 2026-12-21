import { ApiException, HttpApiException, ValidateException } from '@/utils/errors';
import { readOnePassEnvelope } from '@/services/waybill/OnePassUsage';
import { smsCredentials, type SmsDirectoryEnv } from './OnePassSmsDirectory';

const base = 'https://sms.crmeb.net/api/v2/';
const failed = () => new ApiException('一号通短信账号核验失败', 502);
const uncertain = () => new ApiException('未确认短信设置变更，请使用原编号核对状态，勿重复提交', 502);
type Row = Record<string, unknown>;
type Change = { kind: 'open'; sign: string } | { kind: 'sign'; sign: string; phone?: string; code?: string };
type Receipt = { status: 1; sign_status: 0 | 1 };

function object(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw failed();
  return value as Row;
}

function sameSign(current: unknown, target: string) {
  return current === target || current === '〖' + target + '〗' || current === '【' + target + '】';
}

// Account changes are scoped to the dedicated SMS application. Never use
// shipping credentials or forward verification codes to the read endpoints.
export async function changeSmsSettings(env: SmsDirectoryEnv, change: Change, verifyOnly: boolean,
  authorize: () => Promise<void>, claim: () => Promise<boolean>, verify: () => Promise<void>): Promise<Receipt> {
  const { key, secret, account } = smsCredentials(env);
  if (change.kind === 'sign' && ((change.phone !== undefined && change.phone !== account) ||
    (!verifyOnly && (!change.phone || !change.code))))
    throw new ValidateException('请核对绑定手机号和验证码');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  let token = '';
  function bound(source: Row) {
    if ((Object.hasOwn(source, 'account') && source.account !== account) ||
        (Object.hasOwn(source, 'access_key') && source.access_key !== key) ||
        (Object.hasOwn(source, 'phone') && source.phone !== account) ||
        (Object.hasOwn(source, 'success') && source.success !== true)) throw failed();
    return source;
  }

  async function post(path: 'user/login' | 'user/info' | 'sms_v2/info' | 'sms_v2/open' | 'sms_v2/modify',
    body: FormData | URLSearchParams | string) {
    const headers = new Headers();
    if (token) headers.set('Authorization', 'Bearer-' + token);
    if (typeof body === 'string') headers.set('Content-Type','application/json');
    try {
      if (controller.signal.aborted) throw failed();
      const response = await fetch(base + path, { method: 'POST', redirect: 'manual', body, headers, signal: controller.signal });
      const envelope = bound(await readOnePassEnvelope(response, 16384));
      if (controller.signal.aborted) throw failed();
      const { data } = envelope;
      if ((path === 'sms_v2/open' || path === 'sms_v2/modify') &&
        (data == null || data === true || (Array.isArray(data) && data.length === 0))) return {};
      return bound(object(data));
    } catch { throw failed(); }
  }

  async function info() {
    const profile = await post('sms_v2/info', JSON.stringify({ account }));
    if (profile.account !== account || profile.status !== 1 || typeof profile.sign !== 'string' ||
      (profile.sign_status !== 0 && profile.sign_status !== 1)) throw failed();
    return { sign: profile.sign, sign_status: profile.sign_status as 0 | 1 };
  }

  try {
    const form = new FormData();
    form.set('access_key', key);
    form.set('secret_key', secret);
    const login = await post('user/login', form);
    if (typeof login.access_token !== 'string' || !/^[!-~]{1,2000}$/u.test(login.access_token)) throw failed();
    token = login.access_token;
    await authorize();

    let observed: Awaited<ReturnType<typeof info>> | undefined;
    if (!verifyOnly && change.kind === 'open') {
      const application = await post('user/info', new URLSearchParams());
      if (application.account !== account) throw failed();
      const sms = bound(object(application.sms));
      if (sms.open !== 0 && sms.open !== 1) throw failed();
      if (sms.open === 1) {
        await authorize();
        observed = await info();
        if (!sameSign(observed.sign, change.sign)) throw new HttpApiException('短信已开通，请使用修改签名操作', 409, 409);
      }
    } else {
      observed = await info();
      if (!verifyOnly && observed.sign && observed.sign_status === 0 && !sameSign(observed.sign, change.sign))
        throw new HttpApiException('当前签名仍在审核中', 409, 409);
    }

    const matches = observed && sameSign(observed.sign, change.sign);
    if (!verifyOnly && !matches) {
      if (!await claim()) throw new HttpApiException('变更已记录，请核对结果', 409, 409);
      try {
        const params = new URLSearchParams({ sign: change.sign });
        if (change.kind === 'sign') {
          params.set('verify_code', change.code!);
          params.set('phone', account);
        }
        const result = await post(change.kind === 'open' ? 'sms_v2/open' : 'sms_v2/modify', params);
        if (Object.hasOwn(result, 'sign') && !sameSign(result.sign, change.sign)) throw failed();
      } catch { throw uncertain(); }
      await authorize();
      observed = await info().catch(() => { throw uncertain(); });
    }
    if (!observed || !sameSign(observed.sign, change.sign)) throw uncertain();
    await verify();
    return { status: 1, sign_status: observed.sign_status };
  } finally { clearTimeout(timer); }
}
