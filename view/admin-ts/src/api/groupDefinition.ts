import request, { getData } from '@/utils/request';
import type { OperationalGroupName } from '../types/operationalGroupData';

type Draft = { config_name: OperationalGroupName; name: string; info: string; cate_id: 0; revision: string; request_id: string };
type Form = { action: string; method: string; status: boolean; rules: { field: string; value: unknown }[] };
type Saved = { id: number; request_id: string; config_name: OperationalGroupName; replayed: boolean; undo?: string };
type Removed = { id: number; request_id: string; removed: true; replayed: boolean };
const invalid = () => Error('请核对运营图片组和原始回执');
const identifier = (id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const requestId = (id: string) => typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id);
const tag = (value: unknown) => typeof value === 'string' && /^"[a-f0-9]{64}"$/u.test(value);

export async function groupDraft(config_name: OperationalGroupName, signal?: AbortSignal) {
  const form = await getData<Form>(request.get('/setting/group/create', { params: { config_name }, signal }));
  const fields = ['config_name', 'name', 'info', 'cate_id', 'revision', 'request_id'];
  if (form?.action !== 'setting/group' || form.method !== 'POST' || form.status !== true || !Array.isArray(form.rules)
    || form.rules.length !== fields.length || form.rules.some((rule, i) => rule?.field !== fields[i])) throw invalid();
  const draft = Object.fromEntries(form.rules.map(({field, value}) => [field, value])) as Draft;
  if (draft.config_name !== config_name || draft.cate_id !== 0 || typeof draft.name !== 'string' || typeof draft.info !== 'string'
    || typeof draft.revision !== 'string' || !/^[a-f0-9]{64}$/u.test(draft.revision) || !requestId(draft.request_id)) throw invalid();
  return draft;
}

export async function createGroup({config_name, name, info, revision, request_id}: Draft, signal?: AbortSignal) {
  const saved = await getData<Saved>(request.post('/setting/group', {config_name, name, info, cate_id:0, revision, request_id}, { signal }));
  if (!identifier(saved?.id) || saved.request_id !== request_id || saved.config_name !== config_name
    || typeof saved.replayed !== 'boolean' || (saved.undo !== undefined && !tag(saved.undo))) throw invalid();
  return saved;
}

export async function removeCreatedGroup(saved: Saved, confirmedName: OperationalGroupName, signal?: AbortSignal) {
  const { id, request_id, undo } = saved;
  if (!identifier(id) || !requestId(request_id) || !tag(undo) || !confirmedName || saved.config_name !== confirmedName) throw invalid();
  const result = await getData<Removed>(request.delete(`/setting/group/${id}`, {
    headers: { 'Idempotency-Key': request_id, 'If-Match': undo }, signal,
  }));
  if (result?.id !== id || result.request_id !== request_id || result.removed !== true || typeof result.replayed !== 'boolean')
    throw invalid();
  return result;
}
