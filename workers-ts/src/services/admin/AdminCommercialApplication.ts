import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';

const fields = new Set(['company_name','domain_name','order_id','phone','label','captcha']);
const invalid = () => new ValidateException('请核对授权申请信息');
const unavailable = () => new ServiceUnavailableException('无法确认授权申请结果');

// Common/auth_apply only removes a single www prefix immediately above
// the legacy suffix. This rule does not establish ownership of a domain.
function applicationDomain(input: string) {
  if (input.length > 253 || input !== input.toLowerCase()) throw invalid();
  const labels = input.split('.');
  if (labels.length < 2 || !/^[a-z]{2,63}$/u.test(labels.at(-1)!) ||
      labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))) throw invalid();
  const width = /\.(?:com|net|org|gov|edu)\.cn$/u.test(input) ? 3 : 2;
  return labels.length === width + 1 && labels[0] === 'www' ? labels.slice(1).join('.') : input;
}

function field(value: unknown, max: number, required?: string) {
  if (required && (!value || value === '0')) throw new ValidateException(required);
  if (typeof value !== 'string' || value !== value.trim() || [...value].length > max ||
      /[<>\u0000-\u001f\u007f-\u009f\ud800-\udfff\u202a-\u202e\u2066-\u2069]/u.test(value)) throw invalid();
  return value;
}

/** The edition comes from the verified installation. Never infer it from
 * Host, the submitted domain, a browser token or a caller-supplied label. */
export async function readCommercialApplication(request: Request, version: string) {
  if (!version || !/^[A-Za-z0-9._+-]{1,64}$/u.test(version)) throw unavailable();
  const body = await legacyWriteBody(request, 4096);
  if (Object.keys(body).some(key => !fields.has(key))) throw invalid();
  const company_name = field(body.company_name, 128, '请填写公司名称');
  const domain = field(body.domain_name, 253, '请填写授权域名');
  const phone = field(body.phone, 32, '请填写手机号码');
  const order_id = field(body.order_id, 128, '请填写订单id');
  const label = /min/iu.test(version) ? 2 : 3;
  if (body.label !== undefined && body.label !== label && body.label !== String(label)) throw invalid();
  const captcha = field(body.captcha === undefined ? '' : body.captcha, 64);
  if (!/^\+?[0-9]{5,20}$/u.test(phone) || !/^[a-zA-Z0-9_-]+$/u.test(order_id) ||
      !/^[a-zA-Z0-9]*$/u.test(captcha)) throw invalid();
  return { company_name, domain_name: applicationDomain(domain), order_id, phone, label, captcha };
}

/** Accept an application receipt only. It cannot confer a license or
 * authorize a copyright change. The transport must supply bounded UTF-8. */
export function confirmCommercialApplication(raw: string) {
  if (!raw || raw.length > 16384) throw unavailable();
  let result: unknown;
  try { result = parseLevelActivationJson(raw); }
  catch { throw unavailable(); }
  if (!result || typeof result !== 'object' || Array.isArray(result) || !Object.hasOwn(result, 'status'))
    throw unavailable();
  const { status } = result as Record<string,unknown>;
  if (status === 400) throw new ValidateException('授权申请未通过，请核对申请资料');
  if (status !== 200) throw unavailable();
  return { msg: '申请授权成功!', data: null };
}
