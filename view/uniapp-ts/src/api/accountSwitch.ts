import { useAuthStore } from '@/stores/auth';
import { API_BASE, getFormType } from '@/utils/request';

type Source = 'h5' | 'wechat' | 'routine';
type Login = { uid: number; token: string };
const error = () => new Error('账号切换未完成，请重新验证两个账号');
const valid = (token: string) => typeof token === 'string' && token.length <= 8192 &&
  /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);

// Each leg authenticates separately. Never persist the second login or pass
// a bearer in a URL, JSON body, error or generic automatic retry handler.
function post(token: string, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    uni.request({
      url: `${API_BASE}/api/switch_h5`, method: 'POST', timeout: 12000, withCredentials: false,
      header: { 'Authori-zation': 'Bearer ' + token, 'Form-type': getFormType(), 'Content-Type': 'application/json' },
      data,
      success(response) {
        const body = response.data as { status?: number; data?: Record<string, unknown> } | null;
        if (response.statusCode !== 200 || body?.status !== 200 || !body.data || typeof body.data !== 'object') reject(error());
        else resolve(body.data);
      },
      fail: () => reject(error()),
    });
  });
}

/** Called after an independent target login and explicit user confirmation.
 * The current store must still belong to the initiating session. */
export async function switchH5Login(from: Source, target: Login, confirmed: true): Promise<void> {
  const auth = useAuthStore();
  const { uid, token, sessionVersion } = auth, { uid: destination, token: second } = target;
  const current = () => auth.uid === uid && auth.token === token && auth.sessionVersion === sessionVersion &&
    uni.getStorageSync('uni_token') === token && Number(uni.getStorageSync('uni_uid')) === uid;
  if (confirmed !== true || !['routine', 'wechat', 'h5'].includes(from) || !Number.isSafeInteger(uid) || uid <= 0 ||
    !Number.isSafeInteger(destination) || destination <= 0 || destination === uid ||
    !valid(token) || !valid(second) || token === second || !current()) throw error();
  const { ticket, expires_time } = await post(token, { from, prepare: true });
  if (!current() || typeof ticket !== 'string' || !/^[a-f0-9-]{36}$/.test(ticket) ||
    !Number.isSafeInteger(expires_time) || Number(expires_time) * 1000 <= Date.now()) throw error();
  const reply = await post(second, { from, ticket, confirmed });
  const source = reply.userInfo as { uid?: number; user_type?: string } | undefined;
  if (!current() || reply.uid !== destination || source?.uid !== uid || source.user_type !== from ||
    !Number.isSafeInteger(reply.expires_time) || Number(reply.expires_time) * 1000 <= Date.now() ||
    typeof reply.token !== 'string' || !valid(reply.token) || reply.token === token || reply.token === second) throw error();
  auth.setLogin(reply.token, destination);
}
