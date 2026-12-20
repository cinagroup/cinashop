import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

export interface ServiceRecord {
  id: number;
  service_id: number;
  online: number;
  mssage_num: number;
  message_type: number;
  add_time: number;
  update_time: number;
  version: string;
}
export interface ServiceDialogue {
  id: number;
  direction: 'service' | 'customer';
  add_time: number;
  msn_type: number;
  type: number;
  msn: string | null;
  redacted: boolean;
}
type Page<T> = { list: T[]; page: number; limit: number; count: number };
type Pagination = { page?: number; limit?: number };
const invalid = () => Error('客服接待记录或登录状态已改变，请重新选择');
const id = (n: number) => Number.isInteger(n) && n > 0 && n <= 2147483647;
export function mayReviewService(detail: boolean) {
  const admin = getAdminSession();
  const needed = ['service.view', 'service_directory.view', 'service_record.view', 'user.view'];
  if (detail) needed.push('service_dialogue.view');
  return !!getToken() && admin?.userInfo.division_id === 0 &&
    (admin.userInfo.level === 0 || needed.every(key => admin.uniqueAuth.includes(key)));
}

function begin(serviceId: number | undefined, signal: AbortSignal, detail: boolean) {
  const token = getToken(), identity = localStorage.getItem('admin_session');
  function check() {
    if ((serviceId !== undefined && !id(serviceId)) || signal.aborted || !token || token !== getToken() ||
      identity !== localStorage.getItem('admin_session') || !mayReviewService(detail)) throw invalid();
  }
  check();
  return check;
}

export interface ReviewAgent { id: number; nickname: string; online: number; add_time: number }

export async function reviewAgents(page: number, signal: AbortSignal) {
  const check = begin(undefined, signal, false);
  const result = await getData<Page<ReviewAgent>>(request.get('/app/wechat/kefu', {
    params: { page, limit: 20 }, signal, headers: { 'Cache-Control': 'no-store' },
  }));
  check();
  if (!Array.isArray(result?.list) || result.list.some(row => !id(row.id))) throw invalid();
  return result;
}

export async function serviceRecords(serviceId: number, params: Pagination & { online?: 0 | 1; unread?: 0 | 1 }, signal: AbortSignal) {
  const check = begin(serviceId, signal, false);
  const result = await getData<Page<ServiceRecord>>(request.get(`/app/wechat/kefu/record/${serviceId}`, {
    params, signal, headers: { 'Cache-Control': 'no-store' },
  }));
  check();
  if (!Array.isArray(result?.list) || result.list.some(row => row.service_id !== serviceId ||
    !id(row.id) || !/^[a-f0-9]{64}$/u.test(row.version))) throw invalid();
  return result;
}

export async function serviceDialogue(row: ServiceRecord, filters: Pagination & { msn_type?: number }, signal: AbortSignal) {
  const { id: recordId, service_id: serviceId, version } = row;
  const check = begin(serviceId, signal, true);
  if (!id(recordId) || !/^[a-f0-9]{64}$/u.test(version)) throw invalid();
  const result = await getData<Page<ServiceDialogue> & { service_id: number; record_id: number }>(
    request.get('/app/wechat/kefu/chat_list', { params: { ...filters, service_id: serviceId, record_id: recordId }, signal,
      headers: { 'If-Match': '"' + version + '"', 'Cache-Control': 'no-store' } }));
  check();
  if (row.id !== recordId || row.service_id !== serviceId || row.version !== version ||
    result?.service_id !== serviceId || result.record_id !== recordId || !Array.isArray(result.list) ||
    result.list.some(entry => !id(entry.id) || !['service', 'customer'].includes(entry.direction) ||
      (entry.redacted === true ? entry.msn !== null :
        entry.redacted !== false || entry.msn_type !== 1 || typeof entry.msn !== 'string'))) throw invalid();
  return result;
}
