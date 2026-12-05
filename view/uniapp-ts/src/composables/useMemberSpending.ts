import { computed, onScopeDispose, ref, watch } from 'vue';
import { onHide, onReachBottom, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';
import { createMemberSpendingRequests, MEMBER_SPENDING_PREVIEW_LIMIT, MEMBER_SPENDING_HISTORY_LIMIT, MEMBER_SPENDING_MAX_PAGE,
  validateMemberSpendingRange, type MemberSpendingRange, type MemberSpendingQuery, type MemberSpendingRequests, type MemberSpendingRow } from '@/api/memberSpending';
import { distributionDaySeconds, distributionRange, shanghaiDay, type DistributionReportPeriod } from '@/utils/distributionReportFilters';

const historyPath = '/pages/user/spendingRecords';
const previewPaths = ['/pages/user/level', '/pages/annex/vip_grade/index', '/pages/users/user_vip/index'];
const historyPaths = [historyPath, '/pages/annex/record_list/index'];
export const MEMBER_SPENDING_PERIODS: { value: Exclude<DistributionReportPeriod, 'custom'>; label: string }[] = [
  { value: 'all', label: '全部' }, { value: 'today', label: '今日' }, { value: 'yesterday', label: '昨日' }, { value: 'seven', label: '近7日' },
];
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
type DateEvent = { detail?: { value?: unknown } };

/** Independent owner-only spending reader. It never calls level detection,
 * balance/order history, payment APIs or any membership mutation. */
export function useMemberSpending(mode: 'preview' | 'history') {
  const preview = mode === 'preview', limit = preview ? MEMBER_SPENDING_PREVIEW_LIMIT : MEMBER_SPENDING_HISTORY_LIMIT;
  const auth = useAuthStore(), rows = ref<MemberSpendingRow[]>([]), count = ref<number | null>(null),
    page = ref(0), loading = ref(false), loaded = ref(false), error = ref(''), changed = ref(false),
    visible = ref(false), navigating = ref(false), period = ref<DistributionReportPeriod>('all'),
    range = ref<MemberSpendingRange>({ start: 0, stop: 0 }), customOpen = ref(false),
    startDay = ref(shanghaiDay()), stopDay = ref(shanghaiDay()), filterError = ref('');
  const revision = ref(0), actionRevision = ref(0), route = ref(routeKey()), docShown = ref(documentShown());
  let disposed = false, listening = false, readRevision = 0, navigationRevision = 0;
  let request: MemberSpendingRequests | undefined;

  function stored() {
    try {
      const token = uni.getStorageSync('uni_token') || '', uid = Number(uni.getStorageSync('uni_uid')) || 0;
      return typeof token === 'string' && Number.isSafeInteger(uid) && uid >= 0 && uid <= 2147483647
        && !!token === (uid > 0) ? { token, uid } : null;
    } catch { return null; }
  }
  function persisted() { const value = stored(); return !!value && value.token === auth.token && value.uid === auth.uid; }
  function routeMatches(key: string) {
    const path = key.replace(/^#/, '').split('?')[0];
    return !path || (preview ? previewPaths : historyPaths).includes(path);
  }
  const active = () => !disposed && visible.value && docShown.value && documentShown() && routeMatches(route.value) && route.value === routeKey();
  const loggedIn = computed(() => { void revision.value; return !!auth.token && auth.uid > 0 && persisted(); });
  const current = () => active() && !!auth.token && auth.uid > 0 && persisted();
  const hasMore = computed(() => !preview && loaded.value && count.value !== null && rows.value.length < count.value && page.value < MEMBER_SPENDING_MAX_PAGE);
  const capped = computed(() => !preview && loaded.value && count.value !== null && rows.value.length < count.value && page.value >= MEMBER_SPENDING_MAX_PAGE);
  const appliedDates = computed(() => ({ start: range.value.start ? shanghaiDay(range.value.start * 1000) : '',
    stop: range.value.stop ? shanghaiDay(range.value.stop * 1000) : '' }));

  function retire(resetFilters = false) {
    revision.value++; actionRevision.value++; readRevision++; navigationRevision++;
    request?.abort(); request = undefined; loading.value = false; loaded.value = false; navigating.value = false;
    rows.value = []; count.value = null; page.value = 0; error.value = ''; changed.value = false;
    if (resetFilters) {
      period.value = 'all'; range.value = { start: 0, stop: 0 }; customOpen.value = false;
      startDay.value = stopDay.value = shanghaiDay(); filterError.value = '';
    }
  }
  function syncStored() {
    // The preview must not change the membership level's existing auth/
    // eligibility machine. It only reads a matching complete persisted tuple.
    if (preview) return persisted();
    const value = stored();
    if (!value) { retire(true); return false; }
    if (value.uid !== auth.uid || value.token !== auth.token) {
      retire(true); auth.$patch({ ...value, sessionVersion: auth.sessionVersion + 1 });
    }
    return true;
  }
  async function load(append = false) {
    if (!current() || loading.value || navigating.value || append && (!hasMore.value || preview)) return;
    if (!append) retire();
    const ticket = ++readRevision, epoch = revision.value;
    const query: MemberSpendingQuery = { page: append ? page.value + 1 : 1, limit, ...range.value };
    const scope = createMemberSpendingRequests(() => current() && ticket === readRevision && epoch === revision.value
      && range.value.start === query.start && range.value.stop === query.stop, query);
    request = scope; loading.value = true; error.value = ''; changed.value = false; actionRevision.value++;
    try {
      const data = await scope.read();
      if (!scope.active()) return;
      // Page snapshots can advance independently. Detect changes before
      // combining count/order windows and never silently drop duplicates.
      if (append && (count.value !== data.count || rows.value.length !== (query.page - 1) * limit
        || !!rows.value.length && !!data.list.length && rows.value.at(-1)!.id <= data.list[0].id)) {
        retire(); changed.value = true; error.value = '消费记录已变化，请重新读取'; return;
      }
      rows.value = append ? [...rows.value, ...data.list] : data.list;
      count.value = data.count; page.value = query.page; loaded.value = true;
    } catch {
      if (scope.active()) error.value = '消费记录读取失败，请重试';
    } finally {
      if (ticket === readRevision) { loading.value = false; actionRevision.value++; }
      if (request === scope) request = undefined;
      scope.abort();
      if (active() && !persisted()) { retire(true); if (syncStored()) enter(); }
    }
  }
  function enter() { if (current() && !loaded.value && !loading.value && !error.value) void load(); }
  function apply(next: DistributionReportPeriod, nextRange: MemberSpendingRange) {
    if (preview || !current() || navigating.value) return;
    try {
      const validated = validateMemberSpendingRange(nextRange);
      retire(); period.value = next; range.value = validated; customOpen.value = false; filterError.value = '';
      void load();
    } catch { filterError.value = '请选择有效的上海日期范围'; }
  }
  function choosePeriod(next: Exclude<DistributionReportPeriod, 'custom'>) {
    if (preview || !current()) return;
    try { apply(next, distributionRange(next)); }
    catch { filterError.value = '请选择1970年1月2日至2038年1月18日内的日期'; }
  }
  function applyCustom() {
    if (preview || !current() || !customOpen.value || navigating.value) return;
    try {
      const start = distributionDaySeconds(startDay.value), stop = distributionDaySeconds(stopDay.value) + 86399;
      if (start > stop) { filterError.value = '开始日期不能晚于结束日期'; return; }
      apply('custom', { start, stop });
    } catch { filterError.value = '请选择有效的上海日期（1970年1月2日至2038年1月18日）'; }
  }
  function navigate(url: string, valid: () => boolean) {
    if (!valid() || navigating.value) return;
    const ticket = ++navigationRevision, epoch = revision.value, uid = auth.uid, token = auth.token,
      session = auth.sessionVersion, routeAt = route.value;
    navigating.value = true;
    const fail = () => { if (ticket === navigationRevision && active() && revision.value === epoch && route.value === routeAt
      && uid === auth.uid && token === auth.token && session === auth.sessionVersion) {
      navigating.value = false; uni.showToast({ title: '页面打开失败，请重试', icon: 'none' });
    } };
    try { uni.navigateTo({ url, fail }); } catch { fail(); }
  }
  // Host callbacks close over exact actor, route, filter and read epochs.
  // A queued event from a retired card/page cannot select or query new state.
  const controls = computed(() => {
    const epoch = revision.value, attempt = actionRevision.value, uid = auth.uid, token = auth.token,
      version = auth.sessionVersion, routeAt = route.value;
    const valid = () => active() && revision.value === epoch && actionRevision.value === attempt
      && route.value === routeAt && auth.uid === uid && auth.token === token && auth.sessionVersion === version;
    const signed = () => valid() && !!token && uid > 0 && persisted();
    return [{
      key: epoch + ':' + attempt,
      history: () => { if (preview) navigate(historyPath, signed); },
      login: () => { if (!preview) navigate('/pages/auth/login', () => valid() && !stored()?.token && (!token || !persisted())); },
      refresh: () => { if (signed()) void load(); },
      retry: () => { if (signed() && error.value) void load(!changed.value && page.value > 0); },
      more: () => { if (signed() && !error.value && hasMore.value) void load(true); },
      presets: MEMBER_SPENDING_PERIODS.map(item => ({ ...item, choose: () => { if (signed()) choosePeriod(item.value); } })),
      custom: () => {
        if (!preview && signed() && !navigating.value) { customOpen.value = !customOpen.value; filterError.value = ''; actionRevision.value++; }
      },
      start: (event: DateEvent) => {
        if (!preview && signed() && !navigating.value && customOpen.value && typeof event?.detail?.value === 'string') startDay.value = event.detail.value;
      },
      stop: (event: DateEvent) => {
        if (!preview && signed() && !navigating.value && customOpen.value && typeof event?.detail?.value === 'string') stopDay.value = event.detail.value;
      },
      apply: () => { if (signed()) applyCustom(); },
    }];
  });
  function routeChanged() {
    const next = routeKey(), shown = documentShown();
    if (route.value === next && docShown.value === shown) return;
    retire(); customOpen.value = false; filterError.value = ''; route.value = next; docShown.value = shown;
    if (active() && syncStored()) enter();
  }
  function storageChanged() {
    if (!visible.value || disposed) return;
    if (!persisted()) { retire(true); if (active() && syncStored()) enter(); }
    else routeChanged();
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
  const unwatch = watch(() => [auth.uid, auth.token, auth.sessionVersion], () => {
    retire(true); void Promise.resolve().then(enter);
  }, { flush: 'sync' });
  onShow(() => {
    if (disposed) return;
    visible.value = true; retire(); customOpen.value = false; filterError.value = '';
    route.value = routeKey(); docShown.value = documentShown(); listen(); if (syncStored()) enter();
  });
  function hide() { visible.value = false; retire(); customOpen.value = false; filterError.value = ''; unlisten(); }
  function dispose() { if (disposed) return; disposed = true; hide(); unwatch(); }
  onHide(hide); onUnload(dispose); onScopeDispose(dispose);
  if (!preview) onReachBottom(() => { if (current() && !error.value && hasMore.value) void load(true); });
  return { rows, count, page, loading, loaded, error, loggedIn, hasMore, capped, navigating,
    period, range, appliedDates, customOpen, startDay, stopDay, filterError, controls, pageCap: MEMBER_SPENDING_MAX_PAGE * limit };
}
