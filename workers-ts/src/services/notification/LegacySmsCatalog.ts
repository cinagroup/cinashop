import type { Env } from '@/env';
import { readOnePassEnvelope } from '@/services/waybill/OnePassUsage';
import { ApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';

type CatalogEnv = Env & { CRMEB_LEGACY_SMS_ACCOUNT?: string; CRMEB_LEGACY_SMS_WIRE_TOKEN?: string };
export type CatalogKind = 'publicTemplates' | 'price';
type Page = { kind:CatalogKind; page:number; limit:number; owned:''|'0'|'1' };
type Row = Record<string, unknown>;
const root = 'https://sms.crmeb.net/api/sms/';
const invalid = () => new ValidateException('短信目录查询参数无效');
const failed = () => new ApiException('短信目录服务返回异常',502);

export function catalogQuery(kind:CatalogKind, params:URLSearchParams):Page {
  for (const name of params.keys()) {
    if (params.getAll(name).length !== 1 ||
      !(name === 'page' || name === 'limit' || (kind === 'publicTemplates' && name === 'is_have'))) throw invalid();
  }
  const page = params.get('page') ?? '1', limit = params.get('limit') ?? '20', owned = params.get('is_have') ?? '';
  if (!/^[1-9]\d{0,4}$/u.test(page) || !/^[1-9]\d{0,2}$/u.test(limit) || Number(limit)>100 ||
    (Number(page)-1)*Number(limit)>100000 || (owned!=='' && owned!=='0' && owned!=='1')) throw invalid();
  return { kind, page:Number(page), limit:Number(limit), owned };
}

function integer(value:unknown, min=0, max=Number.MAX_SAFE_INTEGER) {
  const n = typeof value === 'string' && /^(0|[1-9]\d{0,15})$/u.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n<min || n>max) throw failed();
  return n;
}
function text(value:unknown, limit:number) {
  if (typeof value !== 'string' || !value.trim() || [...value].length>limit ||
    /[<>\p{Cc}\p{Cf}\p{Cs}]|1[3-9]\d{9}/u.test(value)) throw failed();
  return value;
}

function project(result:Row, input:Page, account:string, token:string) {
  const { page, limit, owned } = input;
  const row = (value:unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw failed();
    const obj = value as Row;
    if (('account' in obj && obj.account !== account) || ('sms_account' in obj && obj.sms_account !== account) ||
      ('success' in obj && obj.success !== true)) throw failed();
    return obj;
  };
  const source = row(row(result).data);
  const count = integer(source.count ?? source.total);
  if (('total' in source && integer(source.total)!==count) || ('count' in source && integer(source.count)!==count) ||
    ('current_page' in source && integer(source.current_page)!==page) || ('per_page' in source && integer(source.per_page)!==limit) ||
    ('page' in source && integer(source.page)!==page) || ('limit' in source && integer(source.limit)!==limit) ||
    !Array.isArray(source.data) || source.data.length!==Math.max(0,Math.min(count-(page-1)*limit,limit))) throw failed();
  const ids = new Set<number>(), templates = new Set<string>();
  const data = source.data.map(raw=>{
    const entry = row(raw), id = integer(entry.id,1);
    if (ids.has(id)) throw failed();
    ids.add(id);
    if (input.kind==='price') {
      const num = integer(entry.num,1);
      const price = typeof entry.price==='number' ? String(entry.price) : entry.price;
      if (typeof price!=='string' || !/^(?:0|[1-9]\d{0,10})(?:\.\d{1,2})?$/u.test(price)) throw failed();
      return { id, num, price };
    }
    const status = integer(entry.status,0,1), is_have = integer(entry.is_have,0,1);
    const templateid = typeof entry.templateid==='number' ? String(integer(entry.templateid,1)) : text(entry.templateid,64);
    if (!/^[A-Za-z0-9_-]{1,64}$/u.test(templateid) || templates.has(templateid) ||
      (owned!=='' && Number(owned)!==is_have)) throw failed();
    templates.add(templateid);
    const type = ['', '验证码', '通知', '推广'][integer(entry.type)] ?? '';
    return { id, templateid, title:text(entry.title,128), content:text(entry.content,4096), type, status, is_have };
  });
  const serialized = JSON.stringify(data);
  if (serialized.includes(token) || serialized.includes(account)) throw failed();
  return { count, data, page, limit };
}

export async function readLegacySmsCatalog(env:CatalogEnv, input:Page) {
  // The old Yunxin driver considered both settings mandatory, even for the
  // price GET. Only publictemp transmits them. Never use OnePass v2 keys.
  const account = env.CRMEB_LEGACY_SMS_ACCOUNT, token = env.CRMEB_LEGACY_SMS_WIRE_TOKEN;
  if (typeof account!=='string' || !/^[A-Za-z0-9_.@-]{5,64}$/u.test(account) ||
    typeof token!=='string' || !/^[0-9a-f]{32}$/u.test(token))
    throw new ServiceUnavailableException('旧短信目录账号未配置');
  const abort = new AbortController();
  const timer = setTimeout(()=>abort.abort(),8000);
  try {
    const params = { page:String(input.page), limit:String(input.limit) };
    const init:RequestInit = { redirect:'manual', signal:abort.signal, cache:'no-store' };
    let response:Response;
    if (input.kind==='price') {
      response = await fetch(root+'meal?'+new URLSearchParams(params),{...init,method:'GET'});
    } else {
      const body = new FormData();
      for (const [key,value] of Object.entries({...params,is_have:input.owned,account,token})) body.set(key,value);
      response = await fetch(root+'publictemp',{...init,method:'POST',body});
    }
    const envelope = await readOnePassEnvelope(response,1048576);
    if (abort.signal.aborted) throw failed();
    return project(envelope,input,account,token);
  } catch { throw failed(); }
  finally { clearTimeout(timer); }
}
