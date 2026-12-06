import { computed, onScopeDispose, ref, watch } from 'vue';
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';

const LEGACY = '/pages/users/privacy/index', CANONICAL = '/pages/user/legalContent';
const LEGAL_TITLES = { user: '用户协议', privacy: '隐私协议', cancel: '注销协议', supplier: '供应商入驻协议', payVip: '会员服务协议' } as const;
type LegalType = keyof typeof LEGAL_TITLES;
const LEGAL_TYPES = Object.keys(LEGAL_TITLES) as LegalType[];
type Mode = 'ready' | 'blocked';
type RouteStatus = 'inactive' | 'invalid' | 'valid';
interface Actor { uid: number; token: string; stamp: string }
interface Scope extends Actor { session: number; route: string; type: LegalType; epoch: number; attempt: number; mode: Mode }
interface Action { id: 'view'; label: string; lease: string; run: () => void }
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
function exactNativeType(options: unknown): LegalType | null {
  if (!options || typeof options !== 'object') return null;
  try {
    const proto = Object.getPrototypeOf(options);
    if (proto !== Object.prototype && proto !== null) return null;
    const keys = Reflect.ownKeys(options);
    if (keys.length !== 1 || keys[0] !== 'type') return null;
    const property = Object.getOwnPropertyDescriptor(options, 'type');
    if (!property || !property.enumerable || !('value' in property) || typeof property.value !== 'string') return null;
    return LEGAL_TYPES.find(type => type === property.value) ?? null;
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
export function invokeLegacyLegalContentAction(lease: string, run: () => void, event: unknown) {
  const provided = (event as { currentTarget?: { dataset?: { legalContentLease?: unknown } } } | null)?.currentTarget?.dataset?.legalContentLease;
  if (provided === lease) { run(); return; }
  // H5's keyed closure already identifies the rendered action even when the
  // event exposes no dataset. Recycled native rows must supply the exact lease.
  // #ifdef H5
  if (provided === undefined && hasBrowser()) run();
  // #endif
}

/** Historical typed public legal entry. Only an explicit, current view action
 * can navigate to the existing canonical viewer; this page does not read
 * agreements or perform consent, cancellation, membership or supplier actions. */
export function useLegacyLegalContentEntry() {
  const auth = useAuthStore();
  const status = ref<RouteStatus>('inactive'), mode = ref<Mode>('blocked'), route = ref(''), type = ref<LegalType | null>(null);
  const visible = ref(false), shown = ref(documentShown()), navigating = ref(false), error = ref(''), epoch = ref(0), attempt = ref(0);
  let disposed = false, listening = false, nativeType: LegalType | null = null, navigationRevision = 0;
  let lastStored = persistedActor()?.stamp ?? null;
  function routeScope(): { status: RouteStatus; route: string; type: LegalType | null } {
    // #ifdef H5
    if (!hasBrowser()) return { status: 'inactive', route: '', type: null };
    // #endif
    const raw = rawHash();
    if (!hasBrowser()) return { status: nativeType ? 'valid' : 'invalid', route: '', type: nativeType };
    const index = raw.indexOf('?'), path = index < 0 ? raw : raw.slice(0, index);
    if (path !== '#' + LEGACY) return { status: 'inactive', route: raw, type: null };
    // Compare the whole raw hash, not Uni's already-decoded options. A raw
    // missing/extra/duplicated/encoded query cannot be normalized into a type.
    const admitted = nativeType && raw === '#' + LEGACY + '?type=' + nativeType ? nativeType : null;
    return { status: admitted ? 'valid' : 'invalid', route: raw, type: admitted };
  }
  const actorMode = (): Mode => {
    const actor = persistedActor();
    if (!actor || actor.uid !== auth.uid || actor.token !== auth.token) return 'blocked';
    return 'ready';
  };
  function ready() {
    const scope = routeScope();
    return !disposed && visible.value && shown.value && documentShown() && status.value === 'valid' && mode.value !== 'blocked'
      && scope.status === 'valid' && scope.route === route.value && scope.type === type.value && actorMode() === mode.value;
  }
  function capture(): Scope | null {
    const actor = persistedActor();
    if (!ready() || !actor || !type.value) return null;
    return { ...actor, session: auth.sessionVersion, route: route.value, type: type.value, epoch: epoch.value, attempt: attempt.value, mode: mode.value };
  }
  function current(scope: Scope) {
    return ready() && mode.value === scope.mode && epoch.value === scope.epoch && route.value === scope.route && type.value === scope.type
      && auth.uid === scope.uid && auth.token === scope.token && auth.sessionVersion === scope.session && persistedActor()?.stamp === scope.stamp;
  }
  function retire() {
    epoch.value = ++nextEpoch; attempt.value++; navigationRevision++; navigating.value = false; error.value = '';
  }
  function refreshScope() {
    retire();
    const view = routeScope();
    route.value = view.route; type.value = view.type; shown.value = documentShown();
    lastStored = persistedActor()?.stamp ?? null;
    status.value = visible.value ? view.status : 'inactive'; mode.value = actorMode();
  }
  function navigate(scope: Scope) {
    if (!current(scope) || scope.attempt !== attempt.value || navigating.value) return;
    const ticket = ++navigationRevision; attempt.value++; navigating.value = true; error.value = '';
    const url = CANONICAL + '?type=' + scope.type;
    const fail = () => {
      if (ticket !== navigationRevision || !current(scope)) return;
      navigationRevision++; attempt.value++; navigating.value = false; error.value = '页面未打开，请重试';
    };
    try { uni.navigateTo({ url, fail }); } catch { fail(); }
  }
  const actions = computed<Action[]>(() => {
    const scope = capture();
    if (!scope) return [];
    const prefix = 'legal-content-entry:' + scope.epoch + ':' + scope.attempt + ':' + scope.type + ':';
    return [{ id: 'view', label: '查看' + LEGAL_TITLES[scope.type], lease: prefix + 'view', run: () => navigate(scope) }];
  });
  function routeChanged() { if (visible.value && !disposed) refreshScope(); }
  function storageChanged(event?: StorageEvent) {
    // Storage events may arrive after the pair has already returned to its
    // old value. Retire that presentation on an observed actor-key event too.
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
    nativeType = exactNativeType(options);
    if (visible.value && !disposed) refreshScope();
  });
  onShow(() => { if (!disposed) { visible.value = true; listen(); refreshScope(); } });
  function hide() { visible.value = false; retire(); status.value = 'inactive'; unlisten(); }
  function dispose() { if (!disposed) { disposed = true; hide(); stop(); after(); } }
  onHide(hide); onUnload(dispose); onScopeDispose(dispose);
  return { status, mode, navigating, error, actions };
}
