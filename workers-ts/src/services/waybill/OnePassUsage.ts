import type { Env } from '@/env';
import { parseLevelActivationJson as parseUniqueJson } from '@/services/admin/AdminLevelActivationInput';
import { ApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';

type Row = Record<string, unknown>;
const invalid = () => new ValidateException('一号通记录查询参数无效');
const failed = () => new ApiException('一号通物流记录读取失败', 502);
const numberPattern = /^[A-Za-z0-9_-]{5,64}$/u;
const origin = 'https://sms.crmeb.net/api/v2/';

function date(value: unknown): value is string {
  if (typeof value !== 'string' || !/^20\d{2}-\d\d-\d\d \d\d:\d\d:\d\d$/u.test(value)) return false;
  const timestamp = Date.parse(value.replace(' ', 'T') + 'Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0,19).replace('T',' ') === value;
}

export function usageQuery(params: URLSearchParams) {
  for (const key of params.keys()) {
    if (!['type','page','limit','num','created_at'].includes(key) || params.getAll(key).length !== 1) throw invalid();
  }
  const type = params.get('type'), num = params.get('num'), range = params.get('created_at');
  const page = params.get('page') ?? '1', limit = params.get('limit') ?? '20';
  if ((type !== '2' && type !== '3') || !/^[1-9]\d{0,4}$/u.test(page) || !/^(?:[1-9]\d?|100)$/u.test(limit)
    || (Number(page)-1)*Number(limit) > 10000 || (type === '2' ? num !== null : !numberPattern.test(num ?? ''))) throw invalid();
  if (range !== null) {
    const parts = range.split('|');
    if (parts.length !== 2 || !parts.every(date) || parts[0] > parts[1]) throw invalid();
  }
  return { type:Number(type), num, range, page:Number(page), limit:Number(limit) };
}
type Query = ReturnType<typeof usageQuery>;

function row(data: unknown): Row {
  if (!data || Array.isArray(data) || typeof data !== 'object') throw failed();
  return data as Row;
}

async function remote(path: string, init: RequestInit, cap: number): Promise<Row> {
  const response = await fetch(origin + path, { ...init, redirect:'manual' });
  const envelope = await readOnePassEnvelope(response, cap);
  return row(envelope.data);
}

export async function readOnePassEnvelope(response: Response, cap: number): Promise<Row> {
  if (response.status !== 200 || response.redirected || !response.body || Number(response.headers.get('content-length')) > cap) {
    void response.body?.cancel().catch(() => undefined);
    throw failed();
  }
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8',{fatal:true,ignoreBOM:false});
  let bytes = 0, text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > cap) throw failed();
      text += decoder.decode(value,{stream:true});
    }
  } catch {
    void reader.cancel().catch(() => undefined);
    throw failed();
  } finally { reader.releaseLock(); }
  const envelope = row(parseUniqueJson(text + decoder.decode()));
  if (envelope.status !== 200) throw failed();
  return envelope;
}

// Never forward sender/recipient data, printer IDs, order references or
// free-form tracking events. Check the unmasked number before projection.
function project(data: Row, query: Query) {
  const { count, list } = data, { page, limit, type, range } = query;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || !Array.isArray(list)
    || list.length !== Math.max(0, Math.min(limit, count - (page - 1) * limit))) throw failed();
  const records = list.map(value => {
    const item = row(value), number = type === 2 ? item.num : item.number;
    const { code, add_time, _resultcode } = item;
    if (typeof number !== 'string' || !numberPattern.test(number) || (query.num && number !== query.num)
      || typeof code !== 'string' || !/^[A-Za-z0-9_-]{1,50}$/u.test(code)
      || code.toUpperCase().includes(number.toUpperCase()) || /\d{11}/u.test(code)
      || !date(add_time) || (range && (add_time < range.slice(0,19) || add_time > range.slice(20)))
      || typeof _resultcode !== 'string' || !_resultcode.trim() || _resultcode.length > 256) throw failed();
    const status = /^(?:成功|失败|打印成功|打印失败|查询成功|查询失败|已签收|在途|派件中|已揽收|无记录|\d{1,4})$/u.test(_resultcode)
      ? _resultcode : '其他';
    return { code, number_tail:number.slice(-4), add_time, status };
  });
  return { type, page, limit, count, list:records };
}

export async function onePassUsage(env: Env, query: Query, authorize: () => Promise<void>) {
  const key = env.CRMEB_ONEPASS_ACCESS_KEY, secret = env.CRMEB_ONEPASS_SECRET_KEY;
  await authorize();
  if (!key || !secret || !/^[!-~]{1,512}$/u.test(key) || !/^[!-~]{1,512}$/u.test(secret))
    throw new ServiceUnavailableException('平台物流服务配置不可用');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  const signal = controller.signal;
  try {
    const form = new FormData();
    form.set('access_key',key);
    form.set('secret_key',secret);
    const login = await remote('user/login',{ method:'POST', body:form, signal },16384).catch(() => { throw failed(); });
    const token = login.access_token;
    if (typeof token !== 'string' || !/^[!-~]{1,2000}$/u.test(token)) throw failed();
    const params = new URLSearchParams({ page:String(query.page), limit:String(query.limit) });
    if (query.range) params.set('created_at',query.range);
    if (query.num) params.set('num',query.num);
    const path = query.type === 2 ? 'expr_dump/record' : 'expr/record';
    await authorize();
    const result = await remote(path + '?' + params, {
      method:'GET', signal, headers:{ Authorization:'Bearer-' + token, 'Content-Type':'application/json' },
    },1048576).catch(() => { throw failed(); });
    const output = project(result,query);
    const json = JSON.stringify(output);
    if ([key,secret,token].some(value => json.includes(JSON.stringify(value).slice(1,-1)))) throw failed();
    await authorize();
    return output;
  } finally { clearTimeout(timer); }
}
