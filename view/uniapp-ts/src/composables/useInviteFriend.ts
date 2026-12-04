import { computed, onScopeDispose, ref, watch } from 'vue';
import { onHide, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';
import { createInviteFriendRequests, inviteFriendAvatar, INVITE_FRIEND_LIMIT, INVITE_FRIEND_MAX_PAGE,
  type InviteFriendQuery, type InviteFriendRequests, type InviteFriendTab, type InvitedFriend } from '@/api/inviteFriend';

const path = '/pages/user/inviteFriend', legacyPath = '/pages/extension/invite_friend/index';
function routeKey() {
  // #ifdef H5
  if (typeof window !== 'undefined') return window.location?.hash ?? '';
  // #endif
  return '';
}
function routeMatches(key: string) {
  const route = key.replace(/^#/, '').split('?')[0];
  return !route || route === path || route === legacyPath;
}
function documentShown() {
  // #ifdef H5
  if (typeof document !== 'undefined') return document.visibilityState !== 'hidden';
  // #endif
  return true;
}

export function useInviteFriend() {
  const auth = useAuthStore(), tab = ref<InviteFriendTab>(0), rows = ref<InvitedFriend[]>([]),
    price = ref<string | null>(null), rule = ref<string | null>(null), count = ref<number | null>(null),
    page = ref(0), loading = ref(false), loaded = ref(false), error = ref(''), changed = ref(false),
    mediaExpired = ref(false), visible = ref(false), navigating = ref(false);
  const revision = ref(0), actionRevision = ref(0), clock = ref(0), failed = ref<number[]>([]);
  const route = ref(routeKey()), docShown = ref(documentShown());
  let disposed = false, listening = false, readRevision = 0, navigationRevision = 0, mediaRevision = 0;
  let agreement = '', request: InviteFriendRequests | undefined, mediaTimer: ReturnType<typeof setTimeout> | undefined;
  function stored() {
    try {
      const token = uni.getStorageSync('uni_token') || '', uid = Number(uni.getStorageSync('uni_uid')) || 0;
      return typeof token === 'string' && Number.isSafeInteger(uid) && uid >= 0 && uid <= 2147483647
        && !!token === (uid > 0) ? { token, uid } : null;
    } catch { return null; }
  }
  function persisted() { const value = stored(); return !!value && value.token === auth.token && value.uid === auth.uid; }
  const active = () => !disposed && visible.value && docShown.value && documentShown() && routeMatches(route.value) && route.value === routeKey();
  const loggedIn = computed(() => { void revision.value; return !!auth.token && auth.uid > 0 && persisted(); });
  const current = () => active() && !!auth.token && auth.uid > 0 && persisted();
  const hasMore = computed(() => loaded.value && count.value !== null && rows.value.length < count.value && page.value < INVITE_FRIEND_MAX_PAGE);
  const capped = computed(() => loaded.value && count.value !== null && rows.value.length < count.value && page.value >= INVITE_FRIEND_MAX_PAGE);

  function clearMedia() {
    mediaRevision++; if (mediaTimer !== undefined) clearTimeout(mediaTimer);
    mediaTimer = undefined; mediaExpired.value = false; failed.value = []; clock.value++;
  }
  function retire(resetTab = false) {
    revision.value++; actionRevision.value++; readRevision++; navigationRevision++;
    request?.abort(); request = undefined; clearMedia();
    loading.value = false; loaded.value = false; navigating.value = false; error.value = ''; changed.value = false;
    rows.value = []; price.value = null; rule.value = null; agreement = ''; count.value = null; page.value = 0;
    if (resetTab) tab.value = 0;
  }
  function syncStored() {
    const value = stored();
    if (!value) { retire(true); return false; }
    if (value.uid !== auth.uid || value.token !== auth.token) {
      retire(true);
      auth.$patch({ ...value, sessionVersion: auth.sessionVersion + 1 });
    }
    return true;
  }
  function scheduleMedia() {
    if (mediaTimer !== undefined) clearTimeout(mediaTimer);
    mediaTimer = undefined; clock.value++;
    const ticket = ++mediaRevision, now = Date.now();
    const deadlines = rows.value.flatMap(row => row.avatarExpiresAt === null ? [] : [row.avatarExpiresAt]);
    mediaExpired.value = deadlines.some(deadline => deadline <= now);
    const future = deadlines.filter(deadline => deadline > now);
    if (!future.length) return;
    mediaTimer = setTimeout(() => {
      mediaTimer = undefined;
      if (current() && ticket === mediaRevision) scheduleMedia();
      // A timer never renews a signed capability or makes a network read.
    }, Math.max(1, Math.min(2147483647, Math.min(...future) - now + 1)));
  }
  async function load(append = false) {
    if (!current() || loading.value || navigating.value || append && !hasMore.value) return;
    if (!append) retire();
    const ticket = ++readRevision, ownerRevision = revision.value;
    const query: InviteFriendQuery = { tab: tab.value, page: append ? page.value + 1 : 1, limit: INVITE_FRIEND_LIMIT };
    const scope = createInviteFriendRequests(() => current() && ticket === readRevision && ownerRevision === revision.value && tab.value === query.tab, query);
    request = scope; loading.value = true; error.value = ''; changed.value = false; actionRevision.value++;
    try {
      const data = await scope.read();
      if (!scope.active()) return;
      // Page and count each come from one server snapshot. Do not silently
      // combine different summary/count/order snapshots across user requests.
      if (append && (count.value !== data.count || price.value !== data.price || agreement !== data.agreement
          || rows.value.length !== (query.page - 1) * INVITE_FRIEND_LIMIT
          || !!data.list.length && !!rows.value.length && rows.value.at(-1)!.uid <= data.list[0].uid)) {
        retire(); changed.value = true; error.value = '邀请成果记录已变化，请重新读取';
        return;
      }
      rows.value = append ? [...rows.value, ...data.list] : data.list;
      price.value = data.price; agreement = data.agreement; rule.value = data.ruleText; count.value = data.count;
      page.value = query.page; loaded.value = true; scheduleMedia();
    } catch {
      if (scope.active()) error.value = '邀请成果读取失败，请重试';
    } finally {
      if (ticket === readRevision) { loading.value = false; actionRevision.value++; }
      if (request === scope) request = undefined;
      scope.abort();
      if (active() && !persisted()) { retire(true); syncStored(); }
    }
  }
  function enter() {
    if (current() && !loaded.value && !loading.value && !error.value) void load();
  }
  function select(next: InviteFriendTab) {
    if (!current() || navigating.value || next === tab.value || (next !== 0 && next !== 1)) return;
    retire(); tab.value = next; void load();
  }
  function navigate(url: string, valid: () => boolean) {
    if (!valid() || navigating.value) return;
    navigating.value = true;
    const ticket = ++navigationRevision;
    const fail = () => {
      if (ticket === navigationRevision && valid()) {
        navigating.value = false;
        uni.showToast({ title: '页面打开失败，请重试', icon: 'none' });
      }
    };
    try { uni.navigateTo({ url, fail }); } catch { fail(); }
  }
  /** The keyed host actions carry the exact context/pagination generation, not
   * a mutable global callback that a retired component could replay. */
  const controls = computed(() => {
    const epoch = revision.value, action = actionRevision.value, selected = tab.value, actor = auth.uid,
      token = auth.token, version = auth.sessionVersion, routeAt = route.value;
    const valid = () => active() && revision.value === epoch && actionRevision.value === action && tab.value === selected
      && route.value === routeAt && auth.uid === actor && auth.token === token && auth.sessionVersion === version;
    const signed = () => valid() && !!token && actor > 0 && persisted();
    return [{
      key: epoch + ':' + action,
      invited: () => { if (signed()) select(0); },
      paid: () => { if (signed()) select(1); },
      more: () => { if (signed() && !error.value && hasMore.value) void load(true); },
      retry: () => { if (signed() && error.value) void load(!changed.value && page.value > 0); },
      refresh: () => { if (signed()) void load(); },
      invite: () => navigate('/pages/user/spread', signed),
      login: () => navigate('/pages/auth/login', () => valid() && !stored()?.token && (!token || !persisted())),
    }];
  });
  const items = computed(() => {
    void clock.value;
    const epoch = revision.value, actor = auth.uid, version = auth.sessionVersion, token = auth.token, selected = tab.value;
    return rows.value.map(row => {
      const uid = row.uid, avatar = row.avatar;
      return { row, key: epoch + ':' + uid, image: current() && !failed.value.includes(uid) ? inviteFriendAvatar(row) : '',
        imageError: () => {
          if (current() && revision.value === epoch && tab.value === selected && auth.uid === actor && auth.token === token
            && auth.sessionVersion === version && rows.value.includes(row) && row.uid === uid && row.avatar === avatar && !failed.value.includes(uid))
            failed.value = [...failed.value, uid];
        } };
    });
  });
  function routeChanged() {
    const next = routeKey(), shown = documentShown();
    if (route.value === next && docShown.value === shown) return;
    retire(); route.value = next; docShown.value = shown;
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
    visible.value = true; retire(); route.value = routeKey(); docShown.value = documentShown();
    listen(); if (syncStored()) enter();
  });
  function hide() { visible.value = false; retire(); unlisten(); }
  function dispose() { if (disposed) return; disposed = true; hide(); unwatch(); }
  onHide(hide); onUnload(dispose); onScopeDispose(dispose);

  return { tab, price, rule, count, page, rows, items, loading, loaded, error, changed, loggedIn,
    hasMore, capped, mediaExpired, navigating, controls, pageCap: INVITE_FRIEND_MAX_PAGE * INVITE_FRIEND_LIMIT };
}
