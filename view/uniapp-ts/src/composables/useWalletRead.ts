import { computed, onScopeDispose, ref, watch } from 'vue';
import { onHide, onLoad, onReachBottom, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';
import { createWalletRequests, WALLET_PAGE_SIZE, WALLET_MAX_PAGE, type WalletDirection,
  type WalletHistoryRow, type WalletOverview, type WalletRequests } from '@/api/walletRead';

const walletPath = '/pages/user/wallet', billPath = '/pages/user/balanceLogs';
const walletRoutes = [walletPath, '/pages/users/user_money/index'];
const billRoutes = [billPath, '/pages/users/user_bill/index'];
const invalidRouteMessage = '余额明细入口无效，请从我的账户重新选择';
const tabs: { type: WalletDirection; label: string }[] = [{ type: 0, label: '全部' }, { type: 1, label: '消费/支出' }, { type: 2, label: '充值/入账' }];
const activities = [{ type: 'combination', label: '拼团' }, { type: 'seckill', label: '限时秒杀' }, { type: 'bargain', label: '砍价' }] as const;
function routeKey() {
  // #ifdef H5
  if (typeof window !== 'undefined') return window.location?.hash ?? '';
  // #endif
  return '';
}
function documentShown() {
  // #ifdef H5
  if (typeof document !== 'undefined') return document.visibilityState !== 'hidden';
  // #endif
  return true;
}
function routePath(key: string) { return key.replace(/^#/, '').split('?')[0]; }
function initialDirection(options: unknown): WalletDirection | null {
  if (options === undefined || options === null) return 0;
  if (typeof options !== 'object' || Array.isArray(options)) return null;
  const keys = Object.keys(options);
  if (!keys.length) return 0;
  if (keys.length !== 1 || keys[0] !== 'type') return null;
  const value = (options as { type?: unknown }).type;
  if (value === '0' || value === 0) return 0;
  if (value === '1' || value === 1) return 1;
  if (value === '2' || value === 2) return 2;
  return null;
}
/** H5 also checks the raw route: a router's object parser can collapse
 * duplicate/array query fields before onLoad receives them. */
function hashDirection(key: string): WalletDirection | null | undefined {
  if (!billRoutes.includes(routePath(key))) return undefined;
  const offset = key.indexOf('?'), query = offset < 0 ? '' : key.slice(offset + 1);
  if (!query) return 0;
  return query.length === 6 && /^type=[012]$/u.test(query) ? Number(query.slice(5)) as WalletDirection : null;
}

/** Wallet totals and bill pages are independent signed read-only views. No
 * payment, recharge creation, balance mutation, provider or shared PC reader. */
export function useWalletRead(mode: 'overview' | 'history') {
  const history = mode === 'history', auth = useAuthStore(), summary = ref<WalletOverview | null>(null),
    rows = ref<WalletHistoryRow[]>([]), count = ref<number | null>(null), page = ref(0),
    selected = ref<WalletDirection>(0), routeError = ref(''), loading = ref(false), loaded = ref(false),
    error = ref(''), changed = ref(false), visible = ref(false), navigating = ref(false);
  const revision = ref(0), actionRevision = ref(0), route = ref(routeKey()), docShown = ref(documentShown());
  let disposed = false, listening = false, readRevision = 0, navigationRevision = 0, initialType: WalletDirection = 0;
  let request: WalletRequests | undefined;
  function stored() {
    try {
      const token = uni.getStorageSync('uni_token') || '', uid = Number(uni.getStorageSync('uni_uid')) || 0;
      return typeof token === 'string' && Number.isSafeInteger(uid) && uid >= 0 && uid <= 2147483647
        && !!token === (uid > 0) ? { token, uid } : null;
    } catch { return null; }
  }
  function persisted() { const value = stored(); return !!value && value.token === auth.token && value.uid === auth.uid; }
  function routeMatches(key: string) { const path = routePath(key); return !path || (history ? billRoutes : walletRoutes).includes(path); }
  const active = () => !disposed && visible.value && docShown.value && documentShown() && routeMatches(route.value) && route.value === routeKey();
  const loggedIn = computed(() => { void revision.value; return !!auth.token && auth.uid > 0 && persisted(); });
  const current = () => active() && !!auth.token && auth.uid > 0 && persisted() && !routeError.value;
  const hasMore = computed(() => history && loaded.value && count.value !== null && rows.value.length < count.value && page.value < WALLET_MAX_PAGE);
  const capped = computed(() => history && loaded.value && count.value !== null && rows.value.length < count.value && page.value >= WALLET_MAX_PAGE);
  // Legacy bill groups follow the first occurrence of each authoritative
  // calendar month; backdated records need not have monotonically dated IDs.
  const groups = computed(() => {
    const grouped = new Map<string, WalletHistoryRow[]>();
    for (const row of rows.value) { const group = grouped.get(row.month); if (group) group.push(row); else grouped.set(row.month, [row]); }
    return [...grouped].map(([month, entries]) => ({ month, label: month || '未记录月份', entries }));
  });
  function retire(resetType = false) {
    revision.value++; actionRevision.value++; readRevision++; navigationRevision++;
    request?.abort(); request = undefined;
    summary.value = null; rows.value = []; count.value = null; page.value = 0;
    loading.value = false; loaded.value = false; navigating.value = false; error.value = ''; changed.value = false;
    if (resetType) selected.value = initialType;
  }
  function setInitial(type: WalletDirection | null) {
    if (type === null) { routeError.value = invalidRouteMessage; initialType = 0; selected.value = 0; }
    else { routeError.value = ''; initialType = type; selected.value = type; }
  }
  function syncStored() {
    const value = stored();
    if (!value) { retire(true); return false; }
    if (value.uid !== auth.uid || value.token !== auth.token) {
      retire(true); auth.$patch({ ...value, sessionVersion: auth.sessionVersion + 1 });
    }
    return true;
  }
  async function load(append = false) {
    if (!current() || loading.value || navigating.value || append && (!history || !hasMore.value)) return;
    if (!append) retire();
    const ticket = ++readRevision, epoch = revision.value, type = selected.value, next = append ? page.value + 1 : 1;
    const scope = createWalletRequests(() => current() && ticket === readRevision && epoch === revision.value && type === selected.value);
    request = scope; loading.value = true; error.value = ''; changed.value = false; actionRevision.value++;
    try {
      if (history) {
        const result = await scope.history({ type, page: next, limit: WALLET_PAGE_SIZE });
        if (!scope.active()) return;
        if (append && (count.value !== result.count || rows.value.length !== (next - 1) * WALLET_PAGE_SIZE
            || !!rows.value.length && !!result.list.length && rows.value.at(-1)!.id <= result.list[0].id)) {
          retire(); changed.value = true; error.value = '余额记录已变化，请重新读取'; return;
        }
        rows.value = append ? [...rows.value, ...result.list] : result.list; count.value = result.count; page.value = next;
      } else {
        const result = await scope.overview(); if (!scope.active()) return; summary.value = result;
      }
      loaded.value = true;
    } catch {
      if (scope.active()) error.value = history ? '余额明细读取失败，请重试' : '账户余额读取失败，请重试';
    } finally {
      if (ticket === readRevision) { loading.value = false; actionRevision.value++; }
      if (request === scope) request = undefined;
      scope.abort();
      if (active() && !persisted()) { retire(true); if (syncStored()) enter(); }
    }
  }
  function enter() { if (current() && !loaded.value && !loading.value && !error.value) void load(); }
  function select(type: WalletDirection) {
    if (!history || !current() || navigating.value || type === selected.value || ![0, 1, 2].includes(type)) return;
    retire(); selected.value = type; void load();
  }
  function navigate(url: string, admitted: () => boolean) {
    if (!admitted() || navigating.value) return;
    const ticket = ++navigationRevision, epoch = revision.value, uid = auth.uid, token = auth.token, session = auth.sessionVersion, routeAt = route.value;
    navigating.value = true;
    const fail = () => { if (ticket === navigationRevision && active() && revision.value === epoch && route.value === routeAt
      && auth.uid === uid && auth.token === token && auth.sessionVersion === session) {
      navigating.value = false; uni.showToast({ title: '页面打开失败，请重试', icon: 'none' });
    } };
    try { uni.navigateTo({ url, fail }); } catch { fail(); }
  }
  const controls = computed(() => {
    const epoch = revision.value, attempt = actionRevision.value, uid = auth.uid, token = auth.token, version = auth.sessionVersion, routeAt = route.value;
    const valid = () => active() && revision.value === epoch && actionRevision.value === attempt && route.value === routeAt
      && auth.uid === uid && auth.token === token && auth.sessionVersion === version;
    const signed = () => valid() && !!token && uid > 0 && persisted();
    const readable = () => signed() && !routeError.value;
    return [{
      key: epoch + ':' + attempt,
      login: () => navigate('/pages/auth/login', () => valid() && !stored()?.token && (!token || !persisted())),
      recharge: () => { if (!history && readable() && summary.value?.balance_enabled && summary.value.recharge_enabled)
        navigate('/pages/user/recharge', readable); },
      debit: () => { if (!history) navigate(billPath + '?type=1', readable); },
      credit: () => { if (!history) navigate(billPath + '?type=2', readable); },
      all: () => { if (!history) navigate(billPath, readable); },
      back: () => { if (history) navigate(walletPath, signed); },
      refresh: () => { if (readable()) void load(); },
      retry: () => { if (readable() && error.value) void load(history && !changed.value && page.value > 0); },
      more: () => { if (readable() && !error.value && hasMore.value) void load(true); },
      tabs: tabs.map(tab => ({ ...tab, choose: () => { if (readable()) select(tab.type); } })),
      activities: activities.map(item => ({ ...item, open: () => {
        if (!history) navigate('/pages/activity/index?type=' + item.type, readable);
      } })),
    }];
  });
  function routeChanged() {
    const next = routeKey(), shown = documentShown();
    if (route.value === next && docShown.value === shown) return;
    const changedRoute = route.value !== next;
    retire(); route.value = next; docShown.value = shown;
    if (history && changedRoute) { const value = hashDirection(next); if (value !== undefined) setInitial(value); }
    if (active() && syncStored()) enter();
  }
  function storageChanged() {
    if (!visible.value || disposed) return;
    if (!persisted()) { retire(true); if (active() && syncStored()) enter(); } else routeChanged();
  }
  function listen() {
    if (listening) return; listening = true;
    // #ifdef H5
    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', routeChanged);
      window.addEventListener('storage', storageChanged); window.addEventListener('focus', storageChanged);
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', routeChanged);
    // #endif
  }
  function unlisten() {
    if (!listening) return; listening = false;
    // #ifdef H5
    if (typeof window !== 'undefined') {
      window.removeEventListener('hashchange', routeChanged);
      window.removeEventListener('storage', storageChanged); window.removeEventListener('focus', storageChanged);
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', routeChanged);
    // #endif
  }
  const unwatch = watch(() => [auth.uid, auth.token, auth.sessionVersion], () => { retire(true); void Promise.resolve().then(enter); }, { flush: 'sync' });
  onLoad(options => {
    if (!history) return;
    retire(); const currentHash = routeKey(); route.value = currentHash;
    const supplied = initialDirection(options), raw = hashDirection(currentHash);
    const hasType = !!options && Object.prototype.hasOwnProperty.call(options, 'type');
    setInitial(supplied === null || raw === null || raw !== undefined && hasType && supplied !== raw ? null : raw ?? supplied);
  });
  onShow(() => {
    if (disposed) return;
    visible.value = true; retire(); const next = routeKey();
    if (history && route.value !== next) { const value = hashDirection(next); if (value !== undefined) setInitial(value); }
    route.value = next; docShown.value = documentShown(); listen(); if (syncStored()) enter();
  });
  function hide() { visible.value = false; retire(); unlisten(); }
  function dispose() { if (disposed) return; disposed = true; hide(); unwatch(); }
  onHide(hide); onUnload(dispose); onScopeDispose(dispose);
  if (history) onReachBottom(() => { if (current() && !error.value && hasMore.value) void load(true); });
  return { summary, rows, groups, count, page, selected, routeError, loading, loaded, error, loggedIn, hasMore, capped,
    navigating, controls, pageCap: WALLET_PAGE_SIZE * WALLET_MAX_PAGE };
}
