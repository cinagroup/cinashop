import { computed, nextTick, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { onHide, onReachBottom, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';
import { walletRecommendationImage, WALLET_RECOMMENDATION_LIMIT, WALLET_RECOMMENDATION_MAX_PAGE } from '@/api/walletRecommendations';
import type { WalletRecommendationBadge } from '@/api/walletRecommendationBadges';
import { apiWalletRecommendationsV5, walletLabelPaletteStyle, type WalletLabelPaletteStyle, type WalletRecommendationWithLabelColors } from '@/api/walletRecommendationLabelColors';

const REQUEST_LIMIT_MS = 12_000;
const routes = ['/pages/user/wallet', '/pages/users/user_money/index'];
let nextScopeLease = 0;
type Timer = ReturnType<typeof setTimeout>;
interface ActorStamp { uid: number; token: string; session: number; persisted: string | null }
interface Scope extends ActorStamp { epoch: number; route: string }
export interface WalletRecommendationLabelItem extends WalletRecommendationBadge {
  image: string; imageKey: string; lease: string; imageError: () => void;
  textStyle: WalletLabelPaletteStyle | null;
}
export interface WalletRecommendationFrameItem {
  image: string; lease: string; imageKey: string; imageError: () => void;
}
export interface WalletRecommendationItem {
  id: number; key: string; title: string; price: string; image: string; imageKey: string;
  brand: WalletRecommendationBadge | null; labels: WalletRecommendationLabelItem[];
  frame: WalletRecommendationFrameItem | null; imageLoad: () => void;
  canOpen: boolean; label: string; open: () => void; imageError: () => void;
}
export interface WalletRecommendationActions { key: string; retry: () => void; refresh: () => void; more: () => void }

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
function routeMatches(key: string) {
  const path = key.replace(/^#/, '').split('?')[0];
  return !path || routes.includes(path);
}
/** This stamp is only a local callback fence, not an authorization requirement
 * or a request parameter. An unreadable storage preference doesn't deny the
 * public catalogue; a changed known value retires pending local callbacks. */
function storedStamp() {
  try {
    const token = uni.getStorageSync('uni_token'), uid = uni.getStorageSync('uni_uid');
    if ((typeof token !== 'string' && token !== undefined && token !== null) ||
        (typeof uid !== 'number' && typeof uid !== 'string' && uid !== undefined && uid !== null)) return null;
    return JSON.stringify([token ?? '', uid ?? '']);
  } catch { return null; }
}

/** Independent public read lifecycle. Even on a signed wallet the transport
 * is anonymous; session changes retire local data/callbacks, never widen the
 * catalogue or couple its outcome to the owner's private balance. */
export function useWalletRecommendations() {
  const auth = useAuthStore(), route = ref(routeKey()), documentVisible = ref(documentShown()), visible = ref(false);
  const rows = shallowRef<WalletRecommendationWithLabelColors[]>([]), count = ref<number | null>(null), page = ref(0), loading = ref(false),
    loaded = ref(false), error = ref(''), changed = ref(false), navigating = ref(false), epoch = ref(0), actionRevision = ref(0),
    clock = ref(0), failedMedia = shallowRef<ReadonlySet<number>>(new Set()),
    failedIcons = shallowRef<ReadonlySet<string>>(new Set()), readyMedia = shallowRef<ReadonlySet<number>>(new Set()),
    failedFrames = shallowRef<ReadonlySet<string>>(new Set());
  let disposed = false, listening = false, readRevision = 0, navigationRevision = 0, expiryRevision = 0;
  let requestTimer: Timer | undefined, expiryTimer: Timer | undefined;
  let lastStored = storedStamp();
  const actor = (): ActorStamp => ({ uid: auth.uid, token: auth.token, session: auth.sessionVersion, persisted: storedStamp() });
  const sameActor = (scope: ActorStamp) => auth.uid === scope.uid && auth.token === scope.token
    && auth.sessionVersion === scope.session && storedStamp() === scope.persisted;
  const active = () => !disposed && visible.value && documentVisible.value && documentShown() && routeMatches(route.value) && routeKey() === route.value;
  const capture = (): Scope => ({ ...actor(), epoch: epoch.value, route: route.value });
  const current = (scope: Scope) => active() && epoch.value === scope.epoch && route.value === scope.route && sameActor(scope);
  const hasMore = computed(() => loaded.value && count.value !== null && rows.value.length < count.value && page.value < WALLET_RECOMMENDATION_MAX_PAGE);
  const capped = computed(() => loaded.value && count.value !== null && rows.value.length < count.value && page.value >= WALLET_RECOMMENDATION_MAX_PAGE);
  function stopReadTimer() { if (requestTimer !== undefined) clearTimeout(requestTimer); requestTimer = undefined; }
  function stopExpiryTimer() { expiryRevision++; if (expiryTimer !== undefined) clearTimeout(expiryTimer); expiryTimer = undefined; }
  function retire() {
    epoch.value = ++nextScopeLease; actionRevision.value++; readRevision++; navigationRevision++;
    stopReadTimer(); stopExpiryTimer(); rows.value = []; count.value = null; page.value = 0;
    loading.value = loaded.value = changed.value = navigating.value = false; error.value = '';
    failedMedia.value = new Set(); failedIcons.value = new Set(); readyMedia.value = new Set(); failedFrames.value = new Set(); clock.value++;
  }
  function scheduleExpiry() {
    stopExpiryTimer(); clock.value++;
    const now = Date.now(), ticket = expiryRevision, scope = capture();
    // A long paginated list can contain many label slots. Scan the nearest
    // future deadline without spreading all those expiries into one call.
    let nearest = Infinity;
    const consider = (value: number | null) => { if (value !== null && value > now && value < nearest) nearest = value; };
    for (const row of rows.value) {
      consider(row.media.expiresAt); consider(row.target.expiresAt);
      if (row.activityFrame) { consider(row.activityFrame.endsAt); consider(row.activityFrame.media.expiresAt); }
      for (const label of row.labels) consider(label.media.expiresAt);
    }
    if (!Number.isFinite(nearest)) return;
    expiryTimer = setTimeout(() => {
      if (ticket !== expiryRevision || !current(scope)) return;
      expiryTimer = undefined; scheduleExpiry();
    }, Math.min(2147483647, Math.max(1, nearest - now)));
  }
  async function load(append = false) {
    if (!active() || loading.value || navigating.value || append && (!hasMore.value || error.value && changed.value)) return;
    if (!append) retire();
    const scope = capture(), ticket = ++readRevision, next = append ? page.value + 1 : 1;
    const valid = () => current(scope) && ticket === readRevision;
    loading.value = true; error.value = ''; changed.value = false; actionRevision.value++;
    requestTimer = setTimeout(() => {
      if (!valid()) return;
      requestTimer = undefined; readRevision++; loading.value = false; actionRevision.value++;
      error.value = '推荐商品读取超时，请重试';
    }, REQUEST_LIMIT_MS);
    try {
      const result = await apiWalletRecommendationsV5(next);
      if (!valid()) return;
      if (append && (count.value !== result.count || rows.value.length !== (next - 1) * WALLET_RECOMMENDATION_LIMIT
          || result.list.some(row => rows.value.some(old => old.id === row.id)))) {
        retire(); changed.value = true; error.value = '推荐商品已变化，请重新读取'; return;
      }
      rows.value = append ? [...rows.value, ...result.list] : result.list;
      count.value = result.count; page.value = result.page; loaded.value = true; scheduleExpiry();
    } catch {
      if (valid()) error.value = '推荐商品读取失败，请重试';
    } finally {
      if (valid()) { stopReadTimer(); loading.value = false; actionRevision.value++; }
      // A raw persisted identity can change before its H5 storage notification.
      // Do not leave that obsolete request's spinner in the active view.
      if (active() && epoch.value === scope.epoch && !sameActor(scope)) replaceScope();
    }
  }
  function enter() { if (active() && !loaded.value && !loading.value && !error.value) void load(); }
  function replaceScope() {
    retire(); route.value = routeKey(); documentVisible.value = documentShown(); lastStored = storedStamp();
    const ticket = epoch.value;
    void nextTick(() => { if (ticket === epoch.value) { lastStored = storedStamp(); enter(); } });
  }
  function open(row: WalletRecommendationWithLabelColors, scope: Scope) {
    if (!current(scope) || !rows.value.includes(row) || navigating.value || !row.target.destination
        || row.target.expiresAt !== null && row.target.expiresAt <= Date.now()) return;
    const ticket = ++navigationRevision; navigating.value = true; actionRevision.value++;
    const fail = () => {
      if (ticket === navigationRevision && current(scope)) {
        navigating.value = false; actionRevision.value++;
        uni.showToast({ title: '商品详情打开失败，请重试', icon: 'none' });
      }
    };
    try { uni.navigateTo({ url: row.target.destination, fail }); } catch { fail(); }
  }
  const items = computed<WalletRecommendationItem[]>(() => {
    void clock.value;
    const scope = capture(), now = Date.now();
    return rows.value.map(row => {
      const expired = row.target.expiresAt !== null && row.target.expiresAt <= now;
      const image = active() && !failedMedia.value.has(row.id) ? walletRecommendationImage(row.media, now) : '';
      const labels = row.labels.map(label => {
        // The same label/icon may be attached to several distinct products.
        // Keep a separate row+label+scope lease, not a URL or global label ID.
        const lease = 'label:' + scope.epoch + ':' + row.id + ':' + label.id;
        const icon = label.style_type === 2 && active() && !failedIcons.value.has(lease) ? walletRecommendationImage(label.media, now) : '';
        return { id: label.id, name: label.name, image: icon, lease, imageKey: lease + ':' + (icon ? 'image' : 'text'),
          textStyle: label.style_type === 1 ? walletLabelPaletteStyle(label.palette) : null,
          imageError: () => {
            if (!current(scope) || !icon || !rows.value.includes(row) || !row.labels.includes(label)
                || failedIcons.value.has(lease) || walletRecommendationImage(label.media) !== icon) return;
            failedIcons.value = new Set([...failedIcons.value, lease]);
          },
        };
      });
      // Frame readiness is independent of label icons and the target. Until
      // this exact admitted base picture has loaded, there is no overlay.
      const samePicture = () => current(scope) && !!image && rows.value.includes(row)
        && !failedMedia.value.has(row.id) && walletRecommendationImage(row.media) === image;
      const selection = row.activityFrame;
      let frame: WalletRecommendationFrameItem | null = null;
      if (image && readyMedia.value.has(row.id) && selection && selection.endsAt > now) {
        const lease = 'frame:' + scope.epoch + ':' + row.id + ':' + selection.id;
        const preview = !failedFrames.value.has(lease) ? walletRecommendationImage(selection.media, now) : '';
        if (preview) frame = { image: preview, lease, imageKey: lease + ':image',
          imageError: () => {
            if (!samePicture() || !readyMedia.value.has(row.id) || row.activityFrame !== selection
                || selection.endsAt <= Date.now() || failedFrames.value.has(lease)
                || walletRecommendationImage(selection.media) !== preview) return;
            failedFrames.value = new Set([...failedFrames.value, lease]);
          },
        };
      }
      return { id: row.id, key: scope.epoch + ':' + row.id, title: row.title, price: row.price, image, brand: row.brand, labels, frame,
        imageKey: scope.epoch + ':' + row.id + ':' + (image ? 'image' : 'empty'),
        imageLoad: () => {
          if (!samePicture() || readyMedia.value.has(row.id)) return;
          readyMedia.value = new Set([...readyMedia.value, row.id]);
        },
        canOpen: !!row.target.destination && !expired, label: expired ? '活动已结束，请刷新推荐' : row.target.label,
        open: () => open(row, scope),
        imageError: () => {
          if (!samePicture()) return;
          failedMedia.value = new Set([...failedMedia.value, row.id]);
          if (readyMedia.value.has(row.id)) readyMedia.value = new Set([...readyMedia.value].filter(id => id !== row.id));
        },
      };
    });
  });
  const mediaExpired = computed(() => {
    void clock.value; return rows.value.some(row => row.media.expiresAt !== null && row.media.expiresAt <= Date.now());
  });
  const actions = computed<WalletRecommendationActions[]>(() => {
    const scope = capture(), attempt = actionRevision.value;
    const valid = () => current(scope) && actionRevision.value === attempt && !loading.value && !navigating.value;
    return [{ key: scope.epoch + ':' + attempt,
      retry: () => { if (valid() && error.value) void load(page.value > 0 && !changed.value); },
      refresh: () => { if (valid()) void load(); },
      more: () => { if (valid() && !error.value && hasMore.value) void load(true); },
    }];
  });
  // Notifications themselves are boundaries, including rapid away/back ABA
  // where the raw hash/visibility has already returned to the prior value.
  function routeChanged() { if (visible.value && !disposed) replaceScope(); }
  function storageChanged() {
    if (!visible.value || disposed) return;
    if (lastStored !== storedStamp() || route.value !== routeKey() || documentVisible.value !== documentShown()) replaceScope();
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
  const unwatch = watch(() => [auth.uid, auth.token, auth.sessionVersion], replaceScope, { flush: 'sync' });
  onShow(() => { if (!disposed) { visible.value = true; listen(); replaceScope(); } });
  function hide() { visible.value = false; retire(); unlisten(); }
  function dispose() { if (!disposed) { disposed = true; hide(); unwatch(); } }
  onHide(hide); onUnload(dispose); onScopeDispose(dispose);
  onReachBottom(() => { if (active() && !error.value && hasMore.value) void load(true); });
  return { items, count, loaded, loading, error, changed, navigating, hasMore, capped, mediaExpired, actions };
}
