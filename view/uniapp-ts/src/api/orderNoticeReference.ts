import { API_BASE, getFormType } from '@/utils/request';

const MAX_INT32 = 2_147_483_647;
export function orderNoticeBusinessReference(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^[A-Za-z0-9_-]{1,32}$/u.exec(value);
  return match && match[0] === value ? value : null;
}
export function orderNoticeRawQuery(raw: string): string | null {
  const match = /^order_id=([A-Za-z0-9_-]{1,32})$/u.exec(raw);
  return match && match[0] === raw ? match[1]! : null;
}
export function orderNoticeNativeQuery(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null)) return null;
  const keys = Reflect.ownKeys(raw);
  if (keys.length !== 1 || !keys.includes('order_id')) return null;
  const query = raw as Record<string, unknown>;
  return orderNoticeBusinessReference(query.order_id);
}
export type OrderNoticeKind = 'order' | 'membership';
export type OrderNoticeReferenceResult = { kind: OrderNoticeKind } | null;
export interface OrderNoticeReferenceRequest { result: Promise<OrderNoticeReferenceResult>; cancel: () => void }

function exactRecord(raw: unknown, keys: string): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return Object.keys(raw).sort().join(',') === keys ? raw as Record<string, unknown> : null;
}
export function decodeOrderNoticeReference(raw: unknown, uid: number, reference: string): OrderNoticeReferenceResult {
  const row = exactRecord(raw, 'kind,order_no,owner_uid,version');
  if (!Number.isInteger(uid) || uid <= 0 || uid > MAX_INT32 || orderNoticeBusinessReference(reference) !== reference
      || !row || row.version !== 1 || row.owner_uid !== uid || row.order_no !== reference
      || (row.kind !== 'order' && row.kind !== 'membership')) return null;
  return { kind: row.kind };
}

/** Captured owner-only read. The generic requester can clear auth and open
 * login on a failure; this transitional link must never do either. */
export function requestOrderNoticeReference(token: string, uid: number, reference: string): OrderNoticeReferenceRequest {
  let task: UniApp.RequestTask | undefined, timer: ReturnType<typeof setTimeout> | undefined, done = false;
  let finish!: (value: OrderNoticeReferenceResult) => void;
  const result = new Promise<OrderNoticeReferenceResult>(resolve => { finish = resolve; });
  function settle(value: OrderNoticeReferenceResult) {
    if (done) return;
    done = true; if (timer !== undefined) clearTimeout(timer); timer = undefined; finish(value);
  }
  function cancel() {
    if (done) return;
    settle(null);
    try { task?.abort(); } catch { /* Retired native callbacks remain inert. */ }
  }
  if (!token || /[\s\p{Cc}]/u.test(token) || token.length > 8192 || !Number.isInteger(uid) || uid <= 0 || uid > MAX_INT32
      || orderNoticeBusinessReference(reference) !== reference) {
    settle(null); return { result, cancel };
  }
  timer = setTimeout(cancel, 12_000);
  try {
    task = uni.request({
      url: `${API_BASE}/api/order/notice/reference?order_no=${reference}`, method: 'GET', timeout: 12_000, withCredentials: false,
      header: { 'Authori-zation': `Bearer ${token}`, 'Form-type': getFormType() },
      success: response => {
        const body = exactRecord(response.data, 'data,msg,status');
        settle(response.statusCode === 200 && body?.status === 200 && typeof body.msg === 'string'
          ? decodeOrderNoticeReference(body.data, uid, reference) : null);
      },
      fail: () => { settle(null); },
    });
  } catch { settle(null); }
  return { result, cancel };
}
