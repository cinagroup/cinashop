import request, { getData } from '@/utils/request';

type Draft = { id: number; parent_id: number; name: string; code: string; revision: string; request_id: string };
type Form = { action: string; method: string; status: boolean; level: number; type: string; parent_name: string;
  rules: { field: string; value: unknown }[] };
type Saved = { id: number; request_id: string; replayed: boolean };
const invalid = () => Error('地区表单或保存回执不完整，请刷新后核对');
const identifier = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;

function parse(form: Form, id: number, parent?: number) {
  if (form?.action !== 'setting/city/save' || form.method !== 'POST' || form.status !== true ||
    !Number.isInteger(form.level) || form.level < 1 || form.level > 4 ||
    form.type !== ['province','city','area','street'][form.level-1] || typeof form.parent_name !== 'string' ||
    !Array.isArray(form.rules) || form.rules.length !== 6 ||
    form.rules.some((rule,i) => rule?.field !== ['name','code','id','parent_id','revision','request_id'][i])) throw invalid();
  const draft = Object.fromEntries(form.rules.map(rule => [rule.field, rule.value])) as Draft;
  if (draft.id !== id || !identifier(draft.parent_id) || (parent !== undefined && draft.parent_id !== parent) ||
    (form.level === 1) !== (draft.parent_id === 0) || typeof draft.name !== 'string' || typeof draft.code !== 'string' ||
    typeof draft.revision !== 'string' || !/^[a-f0-9]{64}$/.test(draft.revision) ||
    typeof draft.request_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(draft.request_id))
    throw invalid();
  return { level: form.level, parentName: form.parent_name, draft };
}

export async function addCity(parentId: number, signal?: AbortSignal) {
  if (!identifier(parentId)) throw invalid();
  return parse(await getData<Form>(request.get(`/setting/city/add/${parentId}`, { signal })), 0, parentId);
}

export async function editCity(id: number, signal?: AbortSignal) {
  if (!identifier(id) || !id) throw invalid();
  return parse(await getData<Form>(request.get(`/setting/city/${id}/edit`, { signal })), id);
}

// Keep the same draft and request_id on transport retries.
export async function saveCity({ id, parent_id, name, code, request_id, revision }: Draft, signal?: AbortSignal) {
  const data = await getData<Saved>(request.post('/setting/city/save', { id, parent_id, name, code, revision, request_id }, { signal }));
  if (!identifier(data?.id) || !data.id || (id && data.id !== id) ||
    data.request_id !== request_id || typeof data.replayed !== 'boolean') throw invalid();
  return data;
}
