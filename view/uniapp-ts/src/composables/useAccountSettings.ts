import { computed, onScopeDispose, ref, watch, type Ref } from 'vue';
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';
import type { UserCenterSnapshot } from '@/types/userCenter';

const SETTINGS = '/pages/user/settings';
const LEGACY = '/pages/users/user_set/index';
const CENTER = '/pages/user/index';
const LOGIN = '/pages/auth/login';
const DESTINATIONS = [
  { id: 'profile', label: '个人资料', url: '/pages/user/profile' },
  { id: 'address', label: '收货地址', url: '/pages/user/address' },
  { id: 'invoice', label: '发票管理', url: '/pages/user/invoice' },
  { id: 'agreements', label: '协议列表', url: '/pages/user/agreements' },
] as const;
type RouteKind = 'launcher' | 'entry';
type RouteState = 'valid' | 'invalid' | 'inactive';
type ActorState = 'signed' | 'guest' | 'blocked';
interface Actor { uid: number; token: string; session: number; stored: string | null }
interface Scope extends Actor { epoch: number; attempt: number; route: string; mode: ActorState }
export interface SettingsAction { lease: string; id: string; label: string; open: () => void }

let nextEpoch = 0;
function routeKey() {
  // #ifdef H5
  if (typeof window !== 'undefined') return window.location?.hash ?? '';
  // #endif
  return '';
}
function hasBrowserRoute() {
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
function routeState(kind: RouteKind, raw: string, validNativeQuery: boolean): RouteState {
  if (!raw) return hasBrowserRoute() ? 'inactive' : validNativeQuery ? 'valid' : 'invalid';
  const route = raw.replace(/^#/u, ''), offset = route.indexOf('?'), path = offset < 0 ? route : route.slice(0, offset);
  if (kind === 'entry') return path === CENTER ? 'valid' : 'inactive';
  if (path !== SETTINGS && path !== LEGACY) return 'inactive';
  return offset < 0 && validNativeQuery ? 'valid' : 'invalid';
}
function validQuery(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'object'
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) && Reflect.ownKeys(value).length === 0;
}
function canonicalUid(value: unknown): number | null {
  if (value === undefined || value === null || value === '' || value === 0 || value === '0') return 0;
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647 ? value : null;
  if (typeof value !== 'string') return null;
  const match = /^[1-9]\d{0,9}$/u.exec(value);
  return match && match[0] === value && Number(value) <= 2_147_483_647 ? Number(value) : null;
}
function persistedActor(): { uid: number; token: string; stamp: string } | null {
  try {
    const rawToken = uni.getStorageSync('uni_token'), rawUid = uni.getStorageSync('uni_uid');
    const token = rawToken === undefined || rawToken === null ? '' : rawToken;
    const uid = canonicalUid(rawUid);
    if (typeof token !== 'string' || uid === null || (!!token !== (uid > 0))) return null;
    return { uid, token, stamp: JSON.stringify([uid, token]) };
  } catch { return null; }
}

/** Only local visibility, route and actor fences; no account data read or new
 * authentication action. Both actual settings entry and the launcher capture
 * immutable per-presentation actions, including a native event lease. */
function useSettingsScope(kind: RouteKind) {
  const auth = useAuthStore();
  const route = ref(routeKey()), visible = ref(false), shown = ref(documentShown()), routeStatus = ref<RouteState>('inactive');
  const mode = ref<ActorState>('blocked'), navigating = ref(false), error = ref(''), epoch = ref(0), attempt = ref(0);
  let disposed = false, listening = false, validNative = true, navigationRevision = 0;
  let lastStored = persistedActor()?.stamp ?? null;
  const actorMode = (): ActorState => {
    const actor = persistedActor();
    if (!actor || actor.uid !== auth.uid || actor.token !== auth.token) return 'blocked';
    return actor.uid > 0 ? 'signed' : 'guest';
  };
  const routeActive = () => !disposed && visible.value && shown.value && documentShown() && routeStatus.value === 'valid'
    && routeKey() === route.value && routeState(kind, routeKey(), validNative) === 'valid';
  const ready = () => routeActive() && mode.value !== 'blocked' && actorMode() === mode.value;
  const capture = (): Scope => ({ uid: auth.uid, token: auth.token, session: auth.sessionVersion, stored: persistedActor()?.stamp ?? null,
    epoch: epoch.value, attempt: attempt.value, route: route.value, mode: mode.value });
  const current = (scope: Scope) => ready() && epoch.value === scope.epoch && route.value === scope.route && mode.value === scope.mode
    && auth.uid === scope.uid && auth.token === scope.token && auth.sessionVersion === scope.session
    && (persistedActor()?.stamp ?? null) === scope.stored;
  function retire() {
    epoch.value = ++nextEpoch; attempt.value++; navigationRevision++; navigating.value = false; error.value = '';
  }
  function replaceScope() {
    retire(); route.value = routeKey(); shown.value = documentShown(); lastStored = persistedActor()?.stamp ?? null;
    routeStatus.value = visible.value ? routeState(kind, route.value, validNative) : 'inactive';
    mode.value = actorMode();
  }
  function navigate(scope: Scope, target: string, extraCurrent = () => true) {
    if (!current(scope) || scope.attempt !== attempt.value || navigating.value || !extraCurrent()) return;
    if (kind === 'entry' ? target !== SETTINGS
        : scope.mode === 'guest' ? target !== LOGIN : !DESTINATIONS.some(item => item.url === target)) return;
    const ticket = ++navigationRevision; navigating.value = true; attempt.value++; error.value = '';
    const fail = () => {
      if (ticket !== navigationRevision || !current(scope) || !extraCurrent()) return;
      // Retire even a duplicated native failure callback.
      navigationRevision++; navigating.value = false; attempt.value++; error.value = '页面暂未打开，请重试';
      if (kind === 'entry') uni.showToast({ title: error.value, icon: 'none' });
    };
    try { uni.navigateTo({ url: target, fail }); } catch { fail(); }
  }
  function routeChanged() { if (visible.value && !disposed) replaceScope(); }
  function storageChanged() {
    if (visible.value && !disposed && (lastStored !== (persistedActor()?.stamp ?? null) || route.value !== routeKey()
        || shown.value !== documentShown() || mode.value !== actorMode())) replaceScope();
  }
  function listen() {
    if (listening) return; listening = true;
    // #ifdef H5
    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', routeChanged); window.addEventListener('storage', storageChanged);
      window.addEventListener('focus', storageChanged);
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', routeChanged);
    // #endif
  }
  function unlisten() {
    if (!listening) return; listening = false;
    // #ifdef H5
    if (typeof window !== 'undefined') {
      window.removeEventListener('hashchange', routeChanged); window.removeEventListener('storage', storageChanged);
      window.removeEventListener('focus', storageChanged);
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', routeChanged);
    // #endif
  }
  const actorFields = () => [auth.uid, auth.token, auth.sessionVersion];
  const unwatch = watch(actorFields, () => { if (visible.value && !disposed) replaceScope(); }, { flush: 'sync' });
  // Pinia publishes identity before its synchronous native storage writes.
  // Reconcile the completed local pair after that action, never navigate using
  // the intermediate identity and never repaint a previous actor.
  const afterAuth = watch(actorFields, storageChanged, { flush: 'post' });
  if (kind === 'launcher') onLoad(value => { validNative = validQuery(value); if (visible.value && !disposed) replaceScope(); });
  onShow(() => { if (!disposed) { visible.value = true; listen(); replaceScope(); } });
  function hide() { visible.value = false; retire(); routeStatus.value = 'inactive'; unlisten(); }
  function dispose() { if (!disposed) { disposed = true; hide(); unwatch(); afterAuth(); } }
  onHide(hide); onUnload(dispose); onScopeDispose(dispose);
  return { auth, routeStatus, mode, navigating, error, ready, capture, navigate, replaceScope };
}

export function invokeAccountSettingsAction(lease: string, action: () => void, event: unknown) {
  const provided = (event as { currentTarget?: { dataset?: { settingsLease?: unknown } } } | null)?.currentTarget?.dataset?.settingsLease;
  if (provided === undefined || provided === lease) action();
}

/** Actual settings launcher: only the four existing independently-authorized
 * destinations, or an explicit guest login. No guessed identity or reads. */
export function useAccountSettings() {
  const scope = useSettingsScope('launcher');
  const actions = computed<SettingsAction[]>(() => {
    const captured = scope.capture();
    if (!scope.ready()) return [];
    const destinations = captured.mode === 'signed' ? DESTINATIONS : [{ id: 'login', label: '去登录', url: LOGIN }];
    return destinations.map(item => ({ id: item.id, label: item.label,
      lease: 'settings:' + captured.epoch + ':' + captured.attempt + ':' + item.id,
      open: () => scope.navigate(captured, item.url) }));
  });
  return { actions, mode: scope.mode, routeStatus: scope.routeStatus, navigating: scope.navigating, error: scope.error };
}

/** The actual gear lives in the common member header of all five user-center
 * styles. Retain the accepted current snapshot and bind an event lease to it;
 * do not change the existing avatar/profile or other account actions. */
export function useAccountSettingsEntry(snapshot: Ref<UserCenterSnapshot | null>) {
  const scope = useSettingsScope('entry');
  // A newly accepted header snapshot retires older native/DOM handlers even
  // when the exact same uid, token and authored style are reused.
  const unwatch = watch(snapshot, scope.replaceScope, { flush: 'sync' });
  onScopeDispose(unwatch);
  const settingsEntry = computed<SettingsAction[]>(() => {
    const selected = snapshot.value, captured = scope.capture();
    if (!selected || selected.menu.actor_uid !== captured.uid || !scope.ready()) return [];
    return [{ id: 'settings', label: '设置', lease: 'gear:' + captured.epoch + ':' + captured.attempt,
      open: () => scope.navigate(captured, SETTINGS, () => snapshot.value === selected) }];
  });
  return { settingsEntry, settingsNavigating: scope.navigating };
}
