import { computed, onScopeDispose, ref, watch } from 'vue';
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';
import { orderNoticeNativeQuery, orderNoticeRawQuery, requestOrderNoticeReference, type OrderNoticeReferenceRequest, type OrderNoticeKind } from '@/api/orderNoticeReference';

const ROUTE = '/pages/goods/order_details/index';
const ORDER_DETAIL = '/pages/order/detail';
const MEMBERSHIP_HISTORY = '/pages/user/spendingRecords';
type Mode = 'guest' | 'signed' | 'blocked';
type RouteStatus = 'valid' | 'invalid' | 'inactive';
interface Actor { uid: number; token: string; stamp: string }
interface Scope { uid: number; token: string; session: number; stamp: string; route: string; reference: string; epoch: number; action: number; mode: Mode }
interface Action { id: 'login' | 'retry' | 'view' | 'membership'; label: string; lease: string; run: () => void }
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
function persistedActor(): Actor | null {
  try {
    const rawToken = uni.getStorageSync('uni_token'), rawUid = uni.getStorageSync('uni_uid');
    const token = rawToken === undefined || rawToken === null ? '' : rawToken;
    let uid: number;
    if (rawUid === undefined || rawUid === null || rawUid === '' || rawUid === 0 || rawUid === '0') uid = 0;
    else if (typeof rawUid === 'number') uid = rawUid;
    else if (typeof rawUid === 'string' && /^[1-9]\d{0,9}$/u.test(rawUid) && rawUid.trim() === rawUid) uid = Number(rawUid);
    else return null;
    if (typeof token !== 'string' || !Number.isInteger(uid) || uid < 0 || uid > 2_147_483_647 || (!!token !== (uid > 0))) return null;
    return { uid, token, stamp: JSON.stringify([uid, token]) };
  } catch { return null; }
}

export function invokeOrderNoticeAction(lease: string, run: () => void, event: unknown) {
  const provided = (event as { currentTarget?: { dataset?: { orderNoticeLease?: unknown } } } | null)?.currentTarget?.dataset?.orderNoticeLease;
  if (provided === undefined || provided === lease) run();
}

/** Only the proved notification entry, not the existing order detail flow.
 * Never derives a row PK, domain or accepts a supplied account. Route, actor and
 * native callbacks are scoped to one current visible presentation. */
export function useOrderNoticeReference() {
  const auth = useAuthStore();
  const status = ref<RouteStatus>('inactive'), mode = ref<Mode>('blocked'), reference = ref(''), route = ref('');
  const visible = ref(false), shown = ref(documentShown()), loading = ref(false), error = ref(''), resolvedKind = ref<OrderNoticeKind | null>(null), navigating = ref(false);
  const epoch = ref(0), action = ref(0);
  let disposed = false, listening = false, nativeReference: string | null = null, nativeHash = '', navigationRevision = 0;
  let activeRead: OrderNoticeReferenceRequest | null = null, lastStamp = persistedActor()?.stamp ?? null;
  function routeScope(): { status: RouteStatus; reference: string; route: string } {
    const raw = rawHash();
    if (!hasBrowser()) return { status: nativeReference ? 'valid' : 'invalid', reference: nativeReference ?? '', route: '' };
    const value = raw.replace(/^#/u, ''), index = value.indexOf('?'), path = index < 0 ? value : value.slice(0, index);
    if (!raw || path !== ROUTE) return { status: 'inactive', reference: '', route: raw };
    const parsed = index >= 0 ? orderNoticeRawQuery(value.slice(index + 1)) : null;
    // The initial actual native/H5 onLoad options cannot contradict the
    // canonical raw browser hash. Later raw route changes are authoritative.
    return { status: parsed && (raw !== nativeHash || parsed === nativeReference) ? 'valid' : 'invalid',
      reference: parsed ?? '', route: raw };
  }
  function actorMode(): Mode {
    const actor = persistedActor();
    if (!actor || actor.uid !== auth.uid || actor.token !== auth.token) return 'blocked';
    return actor.uid > 0 ? 'signed' : 'guest';
  }
  function ready() {
    const view = routeScope();
    return !disposed && visible.value && shown.value && documentShown() && status.value === 'valid' && mode.value !== 'blocked'
      && view.status === 'valid' && view.reference === reference.value && view.route === route.value && actorMode() === mode.value;
  }
  function capture(): Scope | null {
    const actor = persistedActor();
    if (!ready() || !actor) return null;
    return { uid: actor.uid, token: actor.token, stamp: actor.stamp, session: auth.sessionVersion, route: route.value,
      reference: reference.value, epoch: epoch.value, action: action.value, mode: mode.value };
  }
  function current(captured: Scope) {
    return ready() && epoch.value === captured.epoch && route.value === captured.route && reference.value === captured.reference
      && auth.uid === captured.uid && auth.token === captured.token && auth.sessionVersion === captured.session
      && mode.value === captured.mode && persistedActor()?.stamp === captured.stamp;
  }
  function retire() {
    epoch.value = ++nextEpoch; action.value++; navigationRevision++;
    const previous = activeRead; activeRead = null; previous?.cancel();
    resolvedKind.value = null; loading.value = false; navigating.value = false; error.value = '';
  }
  function refreshScope() {
    retire();
    const view = routeScope();
    route.value = view.route; reference.value = view.reference; shown.value = documentShown();
    lastStamp = persistedActor()?.stamp ?? null;
    status.value = visible.value ? view.status : 'inactive'; mode.value = actorMode();
    const accepted = capture();
    if (accepted?.mode === 'signed') read(accepted);
  }
  function read(captured: Scope) {
    if (!current(captured) || captured.mode !== 'signed' || captured.action !== action.value || loading.value || navigating.value) return;
    action.value++; loading.value = true; error.value = ''; resolvedKind.value = null;
    const accepted = capture();
    if (!accepted) return;
    const request = requestOrderNoticeReference(accepted.token, accepted.uid, accepted.reference);
    if (!current(accepted) || accepted.action !== action.value) { request.cancel(); return; }
    activeRead = request;
    void request.result.then(result => {
      if (activeRead !== request || !current(accepted) || accepted.action !== action.value) return;
      activeRead = null; loading.value = false; action.value++;
      if (result) resolvedKind.value = result.kind;
      else error.value = '订单通知暂不可读取，请核对当前账号后重试';
    });
  }
  function navigate(captured: Scope, expectedKind: OrderNoticeKind | null) {
    if (!current(captured) || captured.action !== action.value || loading.value || navigating.value) return;
    const guest = captured.mode === 'guest' && expectedKind === null;
    if (!guest && (captured.mode !== 'signed' || expectedKind === null || resolvedKind.value !== expectedKind)) return;
    const ticket = ++navigationRevision; action.value++; navigating.value = true;
    const fail = () => {
      if (ticket !== navigationRevision || !current(captured) || (!guest && resolvedKind.value !== expectedKind)) return;
      navigationRevision++; action.value++; navigating.value = false; error.value = '页面未打开，请重试';
    };
    try { uni.navigateTo({ url: guest ? '/pages/auth/login' : expectedKind === 'order' ? ORDER_DETAIL + '?orderId=' + captured.reference : MEMBERSHIP_HISTORY, fail }); }
    catch { fail(); }
  }
  const actions = computed<Action[]>(() => {
    const accepted = capture();
    if (!accepted || loading.value) return [];
    const prefix = 'order-notice:' + accepted.epoch + ':' + accepted.action + ':';
    if (accepted.mode === 'guest') return [{ id: 'login', label: '去登录', lease: prefix + 'login', run: () => navigate(accepted, null) }];
    if (resolvedKind.value === 'order') return [{ id: 'view', label: '查看订单详情', lease: prefix + 'view', run: () => navigate(accepted, 'order') }];
    if (resolvedKind.value === 'membership') return [{ id: 'membership', label: '查看消费记录', lease: prefix + 'membership', run: () => navigate(accepted, 'membership') }];
    if (error.value) return [{ id: 'retry', label: '重试读取', lease: prefix + 'retry', run: () => read(accepted) }];
    return [];
  });
  function routeChanged() { if (visible.value && !disposed) refreshScope(); }
  function storageChanged() {
    if (visible.value && !disposed && (lastStamp !== (persistedActor()?.stamp ?? null) || route.value !== rawHash()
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
  // Retire synchronously during Pinia's multi-field update, but issue no read
  // until the post-write hook can verify the completed local persisted pair.
  const stop = watch(actorFields, () => { if (visible.value && !disposed) { retire(); mode.value = 'blocked'; } }, { flush: 'sync' });
  const after = watch(actorFields, () => { if (visible.value && !disposed) refreshScope(); }, { flush: 'post' });
  onLoad(raw => {
    nativeReference = orderNoticeNativeQuery(raw); nativeHash = rawHash();
    if (visible.value && !disposed) refreshScope();
  });
  onShow(() => { if (!disposed) { visible.value = true; listen(); refreshScope(); } });
  function hide() { visible.value = false; retire(); status.value = 'inactive'; unlisten(); }
  function dispose() { if (!disposed) { disposed = true; hide(); stop(); after(); } }
  onHide(hide); onUnload(dispose); onScopeDispose(dispose);
  return { status, mode, loading, error, resolvedKind, navigating, actions };
}
