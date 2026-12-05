import { API_BASE, getFormType } from '@/utils/request';

export type AccountLogoutOutcome = 'revoked' | 'unknown';
export interface AccountLogoutRequest { result: Promise<AccountLogoutOutcome>; cancel: () => void }

/** The existing signed logout command, not the generic requester: an
 * authentication/transport failure must neither clear a different actor nor
 * initiate login or replay the possibly completed command. The caller owns
 * the captured actor, presentation and the decision to clear local state. */
export function requestAccountSettingsLogout(token: string): AccountLogoutRequest {
  let settled = false, task: UniApp.RequestTask | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  let resolveResult!: (outcome: AccountLogoutOutcome) => void;
  const result = new Promise<AccountLogoutOutcome>(resolve => { resolveResult = resolve; });
  function settle(outcome: AccountLogoutOutcome) {
    if (settled) return;
    settled = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    resolveResult(outcome);
  }
  function cancel() {
    if (settled) return;
    settle('unknown');
    try { task?.abort(); } catch { /* Retirement is final even if native abort fails. */ }
  }
  // Do not normalize an identity or construct a header from invalid local
  // token data; the only accepted response is the fixed success envelope.
  if (!token || /[\s\p{Cc}]/u.test(token) || token.length > 8192) {
    settle('unknown');
    return { result, cancel };
  }
  timer = setTimeout(cancel, 12_000);
  try {
    task = uni.request({
      url: `${API_BASE}/api/logout`, method: 'GET', timeout: 12_000, withCredentials: false,
      header: { 'Authori-zation': `Bearer ${token}`, 'Form-type': getFormType() },
      success: response => {
        const body = response.data as Record<string, unknown> | null;
        const confirmed = response.statusCode === 200 && body !== null && typeof body === 'object' && !Array.isArray(body)
          && Object.keys(body).sort().join(',') === 'data,msg,status'
          && body.status === 200 && body.data === null && typeof body.msg === 'string';
        settle(confirmed ? 'revoked' : 'unknown');
      },
      fail: () => { settle('unknown'); },
    });
  } catch { settle('unknown'); }
  return { result, cancel };
}
