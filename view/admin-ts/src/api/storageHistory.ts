import request, { getData } from '@/utils/request';

type Removal = { method: 'DELETE'; action: string; request_id: string; etag: string };
type Form = { id: number; name: string; type: number; is_ssl: number; runtime_authority: false;
  action: string; method: 'POST'; status: true; rules: {field: string; value: string}[]; removal?: Removal };
type Receipt = { id: number; request_id: string; replayed: boolean; deleted: boolean; runtime_authority: false };
const invalid = () => Error('历史云存储表单或回执无效，请刷新后核对');
const path = 'setting/config/storage/';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export async function storageDomainForm(id: number, signal?: AbortSignal) {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) throw invalid();
  const form = await getData<Form>(request.get(`/setting/config/storage/domain/${id}`, { signal }));
  if (form?.id !== id || form.status !== true || form.runtime_authority !== false || typeof form.name !== 'string' ||
    ![2,3,4].includes(form.type) || ![0,1].includes(form.is_ssl) || form.method !== 'POST' || form.action !== path + 'domain/' + id ||
    !Array.isArray(form.rules) || form.rules.length !== 3 ||
    form.rules.some((rule,i) => rule?.field !== ['domain','revision','request_id'][i] || typeof rule.value !== 'string')) throw invalid();
  const [domain, revision, request_id] = form.rules.map(rule => rule.value);
  if (!/^[0-9a-f]{64}$/.test(revision) || !uuid.test(request_id)) throw invalid();
  const removal = form.removal;
  if (removal !== undefined && (removal?.method !== 'DELETE' || removal.action !== path + id ||
    removal.request_id !== request_id || !/^"[0-9a-f]{64}"$/.test(removal.etag))) throw invalid();
  return { id, name:form.name, type:form.type, ssl:form.is_ssl === 1, domain, revision, request_id, removal };
}
type Draft = Awaited<ReturnType<typeof storageDomainForm>>;

function verify(result: Receipt, draft: Draft, deleted: boolean) {
  if (result?.id !== draft.id || result.request_id !== draft.request_id || result.deleted !== deleted ||
    result.runtime_authority !== false || typeof result.replayed !== 'boolean') throw invalid();
  return result;
}

export async function updateStorageDomain(draft: Draft, domain: string, signal?: AbortSignal) {
  const { id, revision, request_id } = draft;
  const result = await getData<Receipt>(request.post(`/setting/config/storage/domain/${id}`, { domain, revision, request_id }, { signal }));
  return verify(result, draft, false);
}

export async function removeStorageRecord(draft: Draft, confirmedName: string, signal?: AbortSignal) {
  const { id, name, removal, request_id } = draft;
  if (!removal || !name || confirmedName !== name || removal.request_id !== request_id) throw invalid();
  const result = await getData<Receipt>(request.delete(`/setting/config/storage/${id}`, {
    headers: { 'If-Match': removal.etag, 'Idempotency-Key': request_id }, signal,
  }));
  return verify(result, draft, true);
}
