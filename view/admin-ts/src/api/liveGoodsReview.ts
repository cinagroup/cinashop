import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type ReviewTarget = { id: number; goods_id: number; audit_id: number; audit_status: number };
type Receipt = ReviewTarget & { request_id: string };
const valid = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 2147483647;

export function reviewable(row: Partial<ReviewTarget>): row is ReviewTarget {
  return valid(row.id) && valid(row.goods_id) && valid(row.audit_id) && (row.audit_status === 0 || row.audit_status === 1);
}

export function reviewConfirmation(row: ReviewTarget, key: string) {
  if (!reviewable(row) || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(key))
    throw Error('直播商品审核单无效');
  return ['live-review',row.audit_status === 0 ? 'audit' : 'resestAudit',row.id,row.goods_id,row.audit_id,row.audit_status,key].join(':');
}

export async function submitReview(row: ReviewTarget, key: string, confirmation: string, signal?: AbortSignal) {
  const token = getToken(), session = localStorage.getItem('admin_session');
  if (!token || !session || signal?.aborted || reviewConfirmation(row,key) !== confirmation)
    throw Error('请重新确认直播商品及审核单');
  const { id, goods_id, audit_id, audit_status } = row;
  const options = { headers: { 'Idempotency-Key':key, 'X-Admin-Confirmed':confirmation }, signal };
  const data = await getData<Receipt>(audit_status === 0
    ? request.get(`/live/goods/audit/${id}`, options)
    : request.get(`/live/goods/resestAudit/${id}`, options));
  if (getToken() !== token || localStorage.getItem('admin_session') !== session || signal?.aborted ||
    data?.request_id !== key || data.id !== id || data.goods_id !== goods_id || data.audit_status !== 1-audit_status ||
    !valid(data.audit_id) || (data.audit_id === audit_id) !== (audit_status === 1))
    throw Error('请核对微信直播审核结果，勿重复提交');
  return { audit_status:data.audit_status, audit_id:data.audit_id };
}
