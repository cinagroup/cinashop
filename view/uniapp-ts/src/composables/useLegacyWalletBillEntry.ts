import { computed, onScopeDispose, ref, watch } from 'vue';
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';

const LEGACY = '/pages/users/user_bill/index', HISTORY = '/pages/user/balanceLogs';
type Direction = '' | '0' | '1' | '2';
type Mode = 'guest' | 'signed' | 'blocked';
type RouteStatus = 'inactive' | 'invalid' | 'valid';
interface Actor { uid: number; token: string; stamp: string }
interface Scope extends Actor { session: number; route: string; direction: Direction; epoch: number; attempt: number; mode: Mode }
interface Action { id: 'login' | 'view'; label: string; lease: string; run: () => void }
let nextEpoch = 0;

function rawHash() {
  // #ifdef H5
  if (typeof window !== 'undefined') return window.location?.hash ?? '';
  // #endif
  return '';
}
function hasBrowser() {
  // #ifdef H5
  if (typeof window !== 'undefined') return true;
  // #endif
  return false;
}
function documentShown() {
  // #ifdef H5
  if (typeof document !== 'undefined') return document.visibilityState !== 'hidden';
  // #endif
  return true;
}
function directionValue(value: unknown): Direction | null {
  return value === '0' || value === '1' || value === '2' ? value : null;
}
function nativeDirection(options: unknown): Direction | null {
  if (options === undefined || options === null) return '';
  if (typeof options !== 'object' || (Object.getPrototypeOf(options) !== Object.prototype && Object.getPrototypeOf(options) !== null)) return null;
  const keys = Reflect.ownKeys(options);
  if (keys.length === 0) return '';
  return keys.length === 1 && keys[0] === 'type' ? directionValue((options as { type?: unknown }).type) : null;
}
function rawDirection(query: string): Direction | null {
  return query.length === 6 && /^type=[012]$/u.test(query) ? directionValue(query.slice(5)) : null;
}
function persistedActor(): Actor | null {
  try {
    const rawToken = uni.getStorageSync('uni_token'), rawUid = uni.getStorageSync('uni_uid');
    const token = rawToken === undefined || rawToken === null ? '' : rawToken;
    let uid: number;
    if (rawUid === undefined || rawUid === null || rawUid === '' || rawUid === 0 || rawUid === '0') uid = 0;
    else if (typeof rawUid === 'number') uid = rawUid;
    else if (typeof rawUid === 'string' && /^[1-9]\d{0,9}$/u.test(rawUid) && rawUid.trim() === rawUid) uid = Number(rawUid);
    else return null;
    if (typeof token !== 'string' || token.length > 8192 || /[\s\p{Cc}]/u.test(token)
      || !Number.isInteger(uid) || uid < 0 || uid > 2_147_483_647 || (!!token !== (uid > 0))) return null;
    return { uid, token, stamp: JSON.stringify([uid, token]) };
  } catch { return null; }
}
export function invokeLegacyWalletBillAction(lease: string, run: () => void, event: unknown) {
  const provided = (event as { currentTarget?: { dataset?: { walletBillLease?: unknown } } } | null)?.currentTarget?.dataset?.walletBillLease;
  if (provided === undefined || provided === lease) run();
}

/** Physical historical entry for configured Mini wallet notices. This is
 * an explicit scoped navigation launcher only: no wallet DTO, read, write,
 * auth mutation, payment or provider. The canonical ledger owns its existing
 * signed history request and independent owner verification. */
export function useLegacyWalletBillEntry() {
  const auth = useAuthStore();
  const status = ref<RouteStatus>('inactive'), mode = ref<Mode>('blocked'), direction = ref<Direction>(''), route = ref('');
  const visible = ref(false), shown = ref(documentShown()), navigating = ref(false), error = ref(''), epoch = ref(0), attempt = ref(0);
  let disposed = false, listening = false, loadedNative = false, native: Direction | null = null, nativeHash = '', navigationRevision = 0;
  let lastStored = persistedActor()?.stamp ?? null;
  function routeScope(): { status: RouteStatus; direction: Direction; route: string } {
    const raw = rawHash();
    if (!hasBrowser()) return { status: loadedNative && native !== null ? 'valid' : 'invalid', direction: native ?? '', route: '' };
    const value = raw.replace(/^#/u, ''), index = value.indexOf('?'), path = index < 0 ? value : value.slice(0, index);
    if (!raw || path !== LEGACY) return { status: 'inactive', direction: '', route: raw };
    const parsed = index < 0 ? '' : rawDirection(value.slice(index + 1));
    return { status: loadedNative && parsed !== null && (raw !== nativeHash || parsed === native) ? 'valid' : 'invalid',
      direction: parsed ?? '', route: raw };
  }
  const actorMode = (): Mode => {
    const actor = persistedActor();
    if (!actor || actor.uid !== auth.uid || actor.token !== auth.token) return 'blocked';
    return actor.uid > 0 ? 'signed' : 'guest';
  };
  function ready() {
    const scope = routeScope();
    return !disposed && visible.value && shown.value && documentShown() && status.value === 'valid' && mode.value !== 'blocked'
      && scope.status === 'valid' && scope.direction === direction.value && scope.route === route.value && actorMode() === mode.value;
  }
  function capture(): Scope | null {
    const actor = persistedActor();
    if (!ready() || !actor) return null;
    return { ...actor, session: auth.sessionVersion, route: route.value, direction: direction.value, epoch: epoch.value, attempt: attempt.value, mode: mode.value };
  }
  function current(scope: Scope) {
    return ready() && mode.value === scope.mode && epoch.value === scope.epoch && route.value === scope.route && direction.value === scope.direction
      && auth.uid === scope.uid && auth.token === scope.token && auth.sessionVersion === scope.session && persistedActor()?.stamp === scope.stamp;
  }
  function retire() {
    epoch.value = ++nextEpoch; attempt.value++; navigationRevision++; navigating.value = false; error.value = '';
  }
  function refreshScope() {
    retire();
    const view = routeScope();
    route.value = view.route; direction.value = view.direction; shown.value = documentShown();
    lastStored = persistedActor()?.stamp ?? null;
    status.value = visible.value ? view.status : 'inactive'; mode.value = actorMode();
  }
  function navigate(scope: Scope) {
    if (!current(scope) || scope.attempt !== attempt.value || navigating.value) return;
    const ticket = ++navigationRevision; attempt.value++; navigating.value = true; error.value = '';
    const url = scope.mode === 'guest' ? '/pages/auth/login' : HISTORY + (scope.direction === '' ? '' : '?type=' + scope.direction);
    const fail = () => {
      if (ticket !== navigationRevision || !current(scope)) return;
      navigationRevision++; attempt.value++; navigating.value = false; error.value = '页面未打开，请重试';
    };
    try { uni.navigateTo({ url, fail }); } catch { fail(); }
  }
  const actions = computed<Action[]>(() => {
    const scope = capture();
    if (!scope) return [];
    const prefix = 'wallet-bill-entry:' + scope.epoch + ':' + scope.attempt + ':';
    if (scope.mode === 'guest') return [{ id: 'login', label: '去登录', lease: prefix + 'login', run: () => navigate(scope) }];
    const label = scope.direction === '2' ? '查看充值/入账明细' : scope.direction === '1' ? '查看消费/支出明细' : '查看全部余额明细';
    return [{ id: 'view', label, lease: prefix + 'view', run: () => navigate(scope) }];
  });
  function routeChanged() { if (visible.value && !disposed) refreshScope(); }
  function storageChanged() {
    if (visible.value && !disposed && (lastStored !== (persistedActor()?.stamp ?? null) || route.value !== rawHash()
      || shown.value !== documentShown() || mode.value !== actorMode())) refreshScope();
  }
  function listen() {
    if (listening) return; listening = true;
    // #ifdef H5
    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', routeChanged); window.addEventListener('storage', storageChanged); window.addEventListener('focus', storageChanged);
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', routeChanged);
    // #endif
  }
  function unlisten() {
    if (!listening) return; listening = false;
    // #ifdef H5
    if (typeof window !== 'undefined') {
      window.removeEventListener('hashchange', routeChanged); window.removeEventListener('storage', storageChanged); window.removeEventListener('focus', storageChanged);
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', routeChanged);
    // #endif
  }
  const actorFields = () => [auth.uid, auth.token, auth.sessionVersion];
  // Pinia writes actor fields and the persisted pair in separate steps.
  // Retire synchronous old actions, and publish only a completed pair.
  const stop = watch(actorFields, () => { if (visible.value && !disposed) { retire(); mode.value = 'blocked'; } }, { flush: 'sync' });
  const after = watch(actorFields, () => { if (visible.value && !disposed) refreshScope(); }, { flush: 'post' });
  onLoad(options => {
    loadedNative = true; native = nativeDirection(options); nativeHash = rawHash();
    if (visible.value && !disposed) refreshScope();
  });
  onShow(() => { if (!disposed) { visible.value = true; listen(); refreshScope(); } });
  function hide() { visible.value = false; retire(); status.value = 'inactive'; unlisten(); }
  function dispose() { if (!disposed) { disposed = true; hide(); stop(); after(); } }
  onHide(hide); onUnload(dispose); onScopeDispose(dispose);
  return { status, mode, navigating, error, actions };
}
