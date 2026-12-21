import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type Details = { real_name: string; extract_number: string; bank_name: string; bank_address: string; qrcode_url: string };
export type Form = { id: number; extract_type: string; current: Details; net: string; revision: string };
export type Proposal = { id: number; request_id: string; proposed: Details; approval: string; expires: number };
type Result = { id: number; request_id: string; committed: true; replayed: boolean };

function session(signal: AbortSignal) {
  const token = getToken();
  return () => {
    if (!token || signal.aborted || token !== getToken()) throw Error('登录已变化');
    return 'Bearer ' + token;
  };
}
export async function correctionForm(id: number, signal: AbortSignal) {
  const live = session(signal);
  live();
  const form = await getData<Form>(request.get(`/finance/extract/${id}/edit`, { signal, headers: { 'Cache-Control': 'no-store' } }));
  live();
  if (form?.id !== id || !form.current || !/^[a-f0-9]{64}$/u.test(form.revision)) throw Error('无法核对提现申请');
  return form;
}
export async function correct(form: Form, confirmation: string, key: string, signal: AbortSignal, approved?: Proposal) {
  const id = form.id, live = session(signal);
  live();
  if (approved && (approved.request_id !== key || approved.id !== id || approved.expires * 1000 <= Date.now()))
    throw Error('更正确认已失效');
  const options = { signal, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'Idempotency-Key': key, 'X-Admin-Confirmed': approved ? 'extract-correction-save' : 'extract-correction-preview' },
    transformRequest: [(_: unknown, headers: Record<string,unknown>) => {
      if (headers['Authori-zation'] !== live()) throw Error('登录已变化');
      return JSON.stringify({ revision: form.revision, confirmation, approval: approved?.approval });
    }] };
  const result = await getData<Proposal | Result>(request.put(`/finance/extract/${id}`, undefined, options));
  live();
  if (result?.id !== id || result.request_id !== key ||
      (approved ? !('committed' in result) || result.committed !== true :
        !('proposed' in result) || !result.proposed || !/^[a-f0-9]{64}$/u.test(result.approval) ||
        !Number.isInteger(result.expires) || result.expires * 1000 <= Date.now())) throw Error('无法核对结果');
  return result;
}
