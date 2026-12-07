import { computed, onScopeDispose, ref, watch } from 'vue';
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';

const LEGACY = '/pages/users/user_sgin_list/index', HISTORY = '/pages/user/signRecords';
type Mode = 'guest' | 'signed' | 'blocked';
type RouteStatus = 'inactive' | 'invalid' | 'valid';
interface Actor { uid: number; token: string; stamp: string }
interface Scope extends Actor { session: number; route: string; epoch: number; attempt: number; mode: Mode }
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
function validNativeQuery(options: unknown): boolean {
  if (options === undefined || options === null) return true;
  if (typeof options !== 'object') return false;
  try {
    const proto = Object.getPrototypeOf(options);
    return (proto === Object.prototype || proto === null) && Reflect.ownKeys(options).length === 0;
  } catch { return false; }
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
export function invokeLegacySignRecordsAction(lease: string, run: () => void, event: unknown) {
  const provided = (event as { currentTarget?: { dataset?: { signRecordsLease?: unknown } } } | null)?.currentTarget?.dataset?.signRecordsLease;
  if (provided === lease) { run(); return; }
  // H5's keyed handler identifies its original rendered action, even without
  // a dataset. Native recycled rows must provide the exact current lease.
  // #ifdef H5
  if (provided === undefined && hasBrowser()) run();
  // #endif
}

/** Physical historical sign-records entry. Local explicit navigation only:
 * no data read, sign-in, points or experience grants, rewards, reminders,
 * payment or auth mutation. The existing canonical history owns its signed
 * account data contract. */
export function useLegacySignRecordsEntry() {
  const auth = useAuthStore();
  const status = ref<RouteStatus>('inactive'), mode = ref<Mode>('blocked'), route = ref('');
  const visible = ref(false), shown = ref(documentShown()), navigating = ref(false), error = ref(''), epoch = ref(0), attempt = ref(0);
  let disposed = false, listening = false, loadedNative = false, nativeValid = false, navigationRevision = 0;
  let lastStored = persistedActor()?.stamp ?? null;
  function routeScope(): { status: RouteStatus; route: string } {
    // #ifdef H5
    if (!hasBrowser()) return { status: 'inactive', route: '' };
    // #endif
    const raw = rawHash();
    if (!hasBrowser()) return { status: loadedNative && nativeValid ? 'valid' : 'invalid', route: '' };
    const exact = '#' + LEGACY;
    const index = raw.indexOf('?'), path = index < 0 ? raw : raw.slice(0, index);
    if (path !== exact) return { status: 'inactive', route: raw };
    // Never infer a clean route from normalized/decoded Uni options alone.
    return { status: loadedNative && nativeValid && raw === exact ? 'valid' : 'invalid', route: raw };
  }
  const actorMode = (): Mode => {
    const actor = persistedActor();
    if (!actor || actor.uid !== auth.uid || actor.token !== auth.token
      || !Number.isSafeInteger(auth.sessionVersion) || auth.sessionVersion < 0) return 'blocked';
    return actor.uid > 0 ? 'signed' : 'guest';
  };
  function ready() {
    const scope = routeScope();
    return !disposed && visible.value && shown.value && documentShown() && status.value === 'valid' && mode.value !== 'blocked'
      && scope.status === 'valid' && scope.route === route.value && actorMode() === mode.value;
  }
  function capture(): Scope | null {
    const actor = persistedActor();
    if (!ready() || !actor) return null;
    return Object.freeze({ ...actor, session: auth.sessionVersion, route: route.value, epoch: epoch.value, attempt: attempt.value, mode: mode.value });
  }
  function current(scope: Scope) {
    return ready() && mode.value === scope.mode && epoch.value === scope.epoch && route.value === scope.route
      && auth.uid === scope.uid && auth.token === scope.token && auth.sessionVersion === scope.session && persistedActor()?.stamp === scope.stamp;
  }
  function retire() {
    epoch.value = ++nextEpoch; attempt.value++; navigationRevision++; navigating.value = false; error.value = '';
  }
  function refreshScope() {
    retire();
    const view = routeScope();
    route.value = view.route; shown.value = documentShown();
    lastStored = persistedActor()?.stamp ?? null;
    status.value = visible.value ? view.status : 'inactive'; mode.value = actorMode();
  }
  function navigate(scope: Scope) {
    if (scope.epoch !== epoch.value || scope.attempt !== attempt.value || navigating.value) return;
    if (!current(scope)) {
      // A live mismatch observed before an event arrives also retires this
      // presentation; a later silent restoration cannot revive its ticket.
      if (!disposed && visible.value) refreshScope();
      return;
    }
    const ticket = ++navigationRevision; attempt.value++; navigating.value = true; error.value = '';
    const url = scope.mode === 'guest' ? '/pages/auth/login' : HISTORY;
    const fail = () => {
      if (ticket !== navigationRevision || !current(scope)) return;
      navigationRevision++; attempt.value++; navigating.value = false; error.value = '页面未打开，请重试';
    };
    try { uni.navigateTo({ url, fail }); } catch { fail(); }
  }
  const actions = computed<Action[]>(() => {
    const scope = capture();
    if (!scope) return [];
    const prefix = 'sign-records-entry:' + scope.epoch + ':' + scope.attempt + ':';
    if (scope.mode === 'guest') return [{ id: 'login', label: '去登录', lease: prefix + 'login', run: () => navigate(scope) }];
    return [{ id: 'view', label: '查看签到记录', lease: prefix + 'view', run: () => navigate(scope) }];
  });
  function routeChanged() { if (visible.value && !disposed) refreshScope(); }
  function storageChanged(event?: StorageEvent) {
    // Retire an observed actor-key event even if the persisted pair has
    // already returned to its old value before the event was delivered.
    if (visible.value && !disposed && (!event || event.key === null || event.key === 'uni_token' || event.key === 'uni_uid')) refreshScope();
  }
  function focusChanged() {
    if (visible.value && !disposed && (lastStored !== (persistedActor()?.stamp ?? null) || route.value !== rawHash()
      || shown.value !== documentShown() || mode.value !== actorMode())) refreshScope();
  }
  function listen() {
    if (listening) return; listening = true;
    // #ifdef H5
    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', routeChanged); window.addEventListener('storage', storageChanged); window.addEventListener('focus', focusChanged);
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', routeChanged);
    // #endif
  }
  function unlisten() {
    if (!listening) return; listening = false;
    // #ifdef H5
    if (typeof window !== 'undefined') {
      window.removeEventListener('hashchange', routeChanged); window.removeEventListener('storage', storageChanged); window.removeEventListener('focus', focusChanged);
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
    if (disposed) return;
    loadedNative = true; nativeValid = validNativeQuery(options);
    if (visible.value && !disposed) refreshScope();
  });
  onShow(() => { if (!disposed) { visible.value = true; listen(); refreshScope(); } });
  function hide() { visible.value = false; retire(); status.value = 'inactive'; unlisten(); }
  function dispose() { if (!disposed) { disposed = true; hide(); stop(); after(); } }
  onHide(hide); onUnload(dispose); onScopeDispose(dispose);
  return { status, mode, navigating, error, actions };
}
