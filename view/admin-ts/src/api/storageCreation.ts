import request, { getData } from '@/utils/request';

export type StorageFields = { name: string; region: string; domain: string; cname: string; acl: 'private' | 'public-read'; is_ssl: 0 | 1 };
type Envelope = { type: number; revision: string; request_id: string; expires_at: number };
type Form = { type: number; method: string; action: string; runtime_authority: false; status: true;
  rules: { type: string; field: string; value: unknown }[] };
type Receipt = { type: number; id: number; status: 0; runtime_authority: false; request_id: string; replayed: boolean };
const invalid = () => Error('历史空间登记凭据不一致，请重新核对');

export async function prepareStorage(type: number, signal: AbortSignal): Promise<Envelope> {
  if (![2,3,4].includes(type) || signal.aborted) throw invalid();
  const form = await getData<Form>(request.get(`/setting/config/storage/create/${type}`, { signal }));
  if (signal.aborted || form?.status !== true || form.method !== 'POST' || form.runtime_authority !== false
    || form.type !== type || form.action !== 'setting/config/storage/' + type || !Array.isArray(form.rules)
    || form.rules.map(rule => rule.field).join(',') !== 'name,region,acl,domain,cname,is_ssl,request_id,expires_at,revision'
    || form.rules.map(rule => rule.type).join(',') !== 'input,input,select,input,input,radio,hidden,hidden,hidden'
    || form.rules[2].value !== 'private' || form.rules[5].value !== 1) throw invalid();
  const [request_id, expires_at, revision] = form.rules.slice(6).map(rule => rule.value);
  if (typeof request_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(request_id)
    || typeof expires_at !== 'number' || !Number.isSafeInteger(expires_at) || expires_at <= Date.now()/1000
    || typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) throw invalid();
  return { type, request_id, expires_at, revision };
}

export async function registerStorage(form: Envelope, fields: StorageFields, signal: AbortSignal) {
  const { type, request_id, expires_at, revision } = form;
  if (signal.aborted || ![2,3,4].includes(type)) throw invalid();
  const { name, region, acl, domain, cname, is_ssl } = fields;
  const result = await getData<Receipt>(request.post(`/setting/config/storage/${type}`,
    { name, region, acl, domain, cname, is_ssl, request_id, expires_at, revision }, { signal }));
  if (signal.aborted || !Number.isSafeInteger(result?.id) || result.id < 1 || result.id > 2147483647
    || result.type !== type || result.status !== 0 || result.runtime_authority !== false || result.request_id !== request_id
    || typeof result.replayed !== 'boolean') throw invalid();
  return result;
}
