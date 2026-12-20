import { useAuthStore } from '@/stores/auth';
import { API_BASE, getFormType } from '@/utils/request';

const invalid = () => new Error('账号注销结果待核对');
const now = () => Math.floor(Date.now() / 1000);

// Only expose the agreement and a session-bound capability. Neither the
// confirmation nor the password belongs in a URL or persistent store.
function request(token: string, input: { password: string } | { proof: string }): Promise<Record<string, unknown>> {
  const verifying = 'password' in input;
  return new Promise((resolve, reject) => {
    uni.request({
      url: API_BASE + '/api/cancel/user' + (verifying ? '/prepare' : ''),
      timeout: 12000, withCredentials: false,
      method: verifying ? 'POST' : 'GET',
      ...(verifying ? { data: { password: input.password } } : {}),
      header: {
        'Authori-zation': 'Bearer ' + token, 'Form-type': getFormType(),
        ...(verifying ? { 'Content-Type': 'application/json' } :
          { 'Idempotency-Key': input.proof, 'X-Requested-With': 'confirm-account-cancellation' }),
      },
      success(response) {
        const body = response.data as { status?: number; data?: Record<string, unknown> } | null;
        if (response.statusCode !== 200 || body?.status !== 200 || !body.data || typeof body.data !== 'object') reject(invalid());
        else resolve(body.data);
      },
      fail: () => reject(invalid()),
    });
  });
}

export async function reviewCancellation(password: string) {
  const auth = useAuthStore();
  const { token, uid, sessionVersion } = auth;
  const current = () => auth.sessionVersion === sessionVersion && auth.token === token && auth.uid === uid &&
    uni.getStorageSync('uni_token') === token && Number(uni.getStorageSync('uni_uid')) === uid;
  if (!current() || !Number.isSafeInteger(uid) || uid <= 0 || typeof token !== 'string' || token.length > 8192 ||
    !/^[\w-]+\.[\w-]+\.[\w-]+$/u.test(token) || !password || password.length > 128) throw invalid();
  const { uid: subject, agreement, phone_tail: tail, confirmation: proof, expires_at: expires } = await request(token, { password });
  if (!current() || subject !== uid || typeof tail !== 'string' || !/^\d{4}$/u.test(tail) ||
    typeof agreement !== 'string' || !agreement.trim() || agreement.length > 200000 ||
    typeof proof !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.[1-9]\d{9}\.[a-f0-9]{64}$/u.test(proof) ||
    expires !== Number(proof.split('.')[1]) || expires <= now()) throw invalid();

  let busy = false, submitted = false;
  return {
    agreement, tail, expires,
    async confirm(accepted: boolean, typed: string) {
      if (busy || accepted !== true || typed !== '注销' || !current() || (!submitted && expires <= now())) throw invalid();
      busy = submitted = true;
      try {
        const reply = await request(token, { proof });
        if (!current() || reply.uid !== uid || reply.cancelled !== true || typeof reply.replayed !== 'boolean') throw invalid();
        auth.clear();
      } finally { busy = false; }
    },
  };
}
