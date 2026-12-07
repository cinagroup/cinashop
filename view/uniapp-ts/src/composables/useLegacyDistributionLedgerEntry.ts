import { computed, onScopeDispose, ref, watch } from 'vue';
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';

const LEGACY = '/pages/users/user_spread_money/index', CANONICAL = '/pages/user/distributionLedgers';
type Mode = 'guest' | 'signed' | 'blocked';
type RouteStatus = 'inactive' | 'invalid' | 'valid';
interface Actor { uid: number; token: string; stamp: string }
type LedgerSelector = '1' | '2' | '4' | null;
interface Selection { selector: LedgerSelector }
interface Scope extends Actor, Selection { session: number; route: string; epoch: number; attempt: number; mode: Mode }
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
function exactNativeSelection(options: unknown): Selection | null {
  if (options === undefined || options === null) return { selector: null };
  if (typeof options !== 'object') return null;
  try {
    const proto = Object.getPrototypeOf(options), keys = Reflect.ownKeys(options);
    if (proto !== Object.prototype && proto !== null) return null;
    if (keys.length === 0) return { selector: null };
    if (keys.length !== 1 || keys[0] !== 'type') return null;
    const property = Object.getOwnPropertyDescriptor(options, 'type');
    if (!property || !property.enumerable || !('value' in property)) return null;
    const selector: unknown = property.value;
    return selector === '1' || selector === '2' || selector === '4' ? { selector } : null;
  } catch { return null; }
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
export function invokeLegacyDistributionLedgerAction(lease: string, run: () => void, event: unknown) {
  const provided = (event as { currentTarget?: { dataset?: { distributionLedgerLease?: unknown } } } | null)?.currentTarget?.dataset?.distributionLedgerLease;
  if (provided === lease) { run(); return; }
  // H5's keyed handler identifies its original rendered action, even without
  // a dataset. Native recycled rows must provide the exact current lease.
  // #ifdef H5
  if (provided === undefined && hasBrowser()) run();
  // #endif
}

/** Historical physical distribution-ledger entry, local navigation only.
 * The exact optional type selects an existing report presentation; it is not
 * authority or a new backend input. No data read, withdrawal, financial,
 * relationship, payment, media or auth mutation occurs here. */
export function useLegacyDistributionLedgerEntry() {
  const auth = useAuthStore();
  const status = ref<RouteStatus>('inactive'), mode = ref<Mode>('blocked'), route = ref(''), selector = ref<LedgerSelector>(null);
  const visible = ref(false), shown = ref(documentShown()), navigating = ref(false), error = ref(''), epoch = ref(0), attempt = ref(0);
  let disposed = false, listening = false, native: Selection | null = null, navigationRevision = 0;
  let lastStored = persistedActor()?.stamp ?? null;
  function routeScope(): { status: RouteStatus; route: string; selector: LedgerSelector } {
    // #ifdef H5
    if (!hasBrowser()) return { status: 'inactive', route: '', selector: null };
    // #endif
    const raw = rawHash();
    if (!hasBrowser()) return { status: native ? 'valid' : 'invalid', route: '', selector: native?.selector ?? null };
    const exact = '#' + LEGACY;
    const index = raw.indexOf('?'), path = index < 0 ? raw : raw.slice(0, index);
    if (path !== exact) return { status: 'inactive', route: raw, selector: null };
    // Compare the entire raw hash with the separately admitted native
    // selection. No decoder, normalizer, duplicate/unknown key, or fallback.
    const expected = native && exact + (native.selector === null ? '' : '?type=' + native.selector);
    return native && expected === raw ? { status: 'valid', route: raw, selector: native.selector }
      : { status: 'invalid', route: raw, selector: null };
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
      && scope.status === 'valid' && scope.route === route.value && scope.selector === selector.value && actorMode() === mode.value;
  }
  function capture(): Scope | null {
    const actor = persistedActor();
    if (!ready() || !actor) return null;
    return Object.freeze({ ...actor, session: auth.sessionVersion, route: route.value, selector: selector.value, epoch: epoch.value, attempt: attempt.value, mode: mode.value });
  }
  function current(scope: Scope) {
    return ready() && mode.value === scope.mode && epoch.value === scope.epoch && route.value === scope.route && selector.value === scope.selector
      && auth.uid === scope.uid && auth.token === scope.token && auth.sessionVersion === scope.session && persistedActor()?.stamp === scope.stamp;
  }
  function retire() {
    epoch.value = ++nextEpoch; attempt.value++; navigationRevision++; navigating.value = false; error.value = '';
  }
  function refreshScope() {
    retire();
    const view = routeScope();
    route.value = view.route; selector.value = view.selector; shown.value = documentShown();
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
    const url = scope.mode === 'guest' ? '/pages/auth/login' : CANONICAL + (scope.selector === null ? '' : '?type=' + scope.selector);
    const fail = () => {
      if (ticket !== navigationRevision || !current(scope)) return;
      navigationRevision++; attempt.value++; navigating.value = false; error.value = '页面未打开，请重试';
    };
    try { uni.navigateTo({ url, fail }); } catch { fail(); }
  }
  const heading = computed(() => selector.value === '4' ? '提现记录' : '佣金记录');
  const actions = computed<Action[]>(() => {
    const scope = capture();
    if (!scope) return [];
    const prefix = 'distribution-ledger-entry:' + scope.epoch + ':' + scope.attempt + ':' + (scope.selector ?? 'list') + ':';
    if (scope.mode === 'guest') return [{ id: 'login', label: '去登录', lease: prefix + 'login', run: () => navigate(scope) }];
    return [{ id: 'view', label: scope.selector === '4' ? '查看提现记录' : '查看佣金记录', lease: prefix + 'view', run: () => navigate(scope) }];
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
    native = exactNativeSelection(options);
    if (visible.value && !disposed) refreshScope();
  });
  onShow(() => { if (!disposed) { visible.value = true; listen(); refreshScope(); } });
  function hide() { visible.value = false; retire(); status.value = 'inactive'; unlisten(); }
  function dispose() { if (!disposed) { disposed = true; hide(); stop(); after(); } }
  onHide(hide); onUnload(dispose); onScopeDispose(dispose);
  return { status, mode, navigating, error, actions, heading };
}
