import request, { getData } from '@/utils/request';

export const labels = { user_update_push: '用户变更', order_create_push: '订单创建', order_pay_push: '订单支付',
  refund_create_push: '售后申请', refund_cancel_push: '撤销售后' };
export type PushEvent = keyof typeof labels;
type Proof = { id: number; request_id: string; expires_at: number; revision: string };
type Editor = Omit<Proof, 'id'> & { push_open: 0 | 1; delivery_active: false; available: PushEvent[]; selected: PushEvent[] };
type Receipt = { id: number; request_id: string; replayed: boolean };
const error = () => Error('推送配置不可用，请重新核对账号和权限');
function valid(events: PushEvent[]) {
  return Array.isArray(events) && events.length <= 5 && new Set(events).size === events.length
    && events.every(key => typeof key === 'string' && Object.hasOwn(labels, key));
}

export async function loadPush(id: number, appid: string, signal: AbortSignal) {
  if (signal.aborted || !Number.isInteger(id) || id < 1 || id > 2147483647) throw error();
  const row = await getData<{ id: number; appid: string; push_editor?: Editor }>(
    request.get(`/setting/system_out/info/${id}`, { signal }));
  const edit = row?.push_editor;
  if (signal.aborted || row?.id !== id || row.appid !== appid || !edit || edit.delivery_active !== false
    || ![0,1].includes(edit.push_open) || !valid(edit.available) || !valid(edit.selected)
    || typeof edit.request_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(edit.request_id)
    || !Number.isSafeInteger(edit.expires_at) || edit.expires_at <= Date.now()/1000
    || typeof edit.revision !== 'string' || !/^[a-f0-9]{64}$/.test(edit.revision)) throw error();
  const { request_id, revision, expires_at, push_open, available, selected } = edit;
  return { proof: { id, request_id, revision, expires_at }, push_open, available, selected };
}

function receipt(result: Receipt, proof: Proof, signal: AbortSignal) {
  if (signal.aborted || result?.id !== proof.id || result.request_id !== proof.request_id || typeof result.replayed !== 'boolean') throw error();
}

export async function probePush(proof: Proof, signal: AbortSignal) {
  if (signal.aborted) throw error();
  const { id, request_id, revision, expires_at } = proof;
  const result = await getData<Receipt & { verified: true }>(request.post('/setting/system_out/text_out_url',
    { id, request_id, revision, expires_at }, { signal }));
  receipt(result, proof, signal);
  if (result.verified !== true) throw error();
}

export async function savePush(proof: Proof, events: PushEvent[], signal: AbortSignal) {
  const { id, request_id, revision, expires_at } = proof;
  if (signal.aborted || !Number.isInteger(id) || id < 1 || id > 2147483647 || !valid(events)) throw error();
  const push_open = events.length ? 1 : 0;
  const result = await getData<Receipt & { push_open: number; delivery_active: false }>(request.put(`/setting/system_out/set_up/${id}`,
    { id, request_id, revision, expires_at, push_open, events }, { signal }));
  receipt(result, proof, signal);
  if (result.delivery_active !== false || result.push_open !== push_open) throw error();
}
