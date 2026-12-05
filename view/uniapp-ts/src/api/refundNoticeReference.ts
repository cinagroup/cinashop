import { API_BASE, getFormType } from '@/utils/request';

const MAX_INT32 = 2_147_483_647;
export function refundNoticeBusinessReference(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^[A-Za-z0-9_-]{1,50}$/u.exec(value);
  return match && match[0] === value ? value : null;
}
export function refundNoticeRawQuery(raw: string): string | null {
  const match = /^order_id=([A-Za-z0-9_-]{1,50})&isReturen=1$/u.exec(raw);
  return match && match[0] === raw ? match[1]! : null;
}
export function refundNoticeNativeQuery(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null)) return null;
  const keys = Reflect.ownKeys(raw);
  if (keys.length !== 2 || !keys.includes('order_id') || !keys.includes('isReturen')) return null;
  const query = raw as Record<string, unknown>;
  return query.isReturen === '1' ? refundNoticeBusinessReference(query.order_id) : null;
}
export type RefundNoticeReferenceResult = { refundId: number } | null;
export interface RefundNoticeReferenceRequest { result: Promise<RefundNoticeReferenceResult>; cancel: () => void }

function exactRecord(raw: unknown, keys: string): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return Object.keys(raw).sort().join(',') === keys ? raw as Record<string, unknown> : null;
}
export function decodeRefundNoticeReference(raw: unknown, uid: number, reference: string): RefundNoticeReferenceResult {
  const row = exactRecord(raw, 'owner_uid,refund_id,refund_no,version');
  if (!Number.isInteger(uid) || uid <= 0 || uid > MAX_INT32 || refundNoticeBusinessReference(reference) !== reference
      || !row || row.version !== 1 || row.owner_uid !== uid || row.refund_no !== reference
      || typeof row.refund_id !== 'number' || !Number.isInteger(row.refund_id) || row.refund_id <= 0 || row.refund_id > MAX_INT32) return null;
  return { refundId: row.refund_id };
}

/** Captured owner-only read. The generic requester can clear auth and open
 * login on a failure; this transitional link must never do either. */
export function requestRefundNoticeReference(token: string, uid: number, reference: string): RefundNoticeReferenceRequest {
  let task: UniApp.RequestTask | undefined, timer: ReturnType<typeof setTimeout> | undefined, done = false;
  let finish!: (value: RefundNoticeReferenceResult) => void;
  const result = new Promise<RefundNoticeReferenceResult>(resolve => { finish = resolve; });
  function settle(value: RefundNoticeReferenceResult) {
    if (done) return;
    done = true; if (timer !== undefined) clearTimeout(timer); timer = undefined; finish(value);
  }
  function cancel() {
    if (done) return;
    settle(null);
    try { task?.abort(); } catch { /* Retired native callbacks remain inert. */ }
  }
  if (!token || /[\s\p{Cc}]/u.test(token) || token.length > 8192 || !Number.isInteger(uid) || uid <= 0 || uid > MAX_INT32
      || refundNoticeBusinessReference(reference) !== reference) {
    settle(null); return { result, cancel };
  }
  timer = setTimeout(cancel, 12_000);
  try {
    task = uni.request({
      url: `${API_BASE}/api/order/refund/reference?refund_no=${reference}`, method: 'GET', timeout: 12_000, withCredentials: false,
      header: { 'Authori-zation': `Bearer ${token}`, 'Form-type': getFormType() },
      success: response => {
        const body = exactRecord(response.data, 'data,msg,status');
        settle(response.statusCode === 200 && body?.status === 200 && typeof body.msg === 'string'
          ? decodeRefundNoticeReference(body.data, uid, reference) : null);
      },
      fail: () => { settle(null); },
    });
  } catch { settle(null); }
  return { result, cancel };
}
