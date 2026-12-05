import { computed, nextTick, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { onHide, onLoad, onReachBottom, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';
import { resolveRegisteredPageRoute } from '@/config/navigation';
import { apiProductCommunityOverview, PRODUCT_COMMUNITY_LIMIT, PRODUCT_COMMUNITY_MAX_PAGE,
  type ProductCommunityIdentity, type ProductCommunityPost } from '@/api/productCommunityOverview';
import { walletRecommendationImage } from '@/api/walletRecommendations';

const PATH = '/pages/goods/productCommunity';
const OLD_PATH = '/pages/goods/goodsDiscover/index';
const QUERY_PREFIX = PATH + '?productId=';
const REQUEST_LIMIT_MS = 12_000;
let nextEpoch = 0;
type Timer = ReturnType<typeof setTimeout>;
type RouteState = { state: 'valid'; id: number } | { state: 'invalid' | 'inactive' };
interface Actor { uid: number; token: string; session: number; stored: string | null }
interface Scope extends Actor { epoch: number; route: string; productId: number }
interface PictureView { image: string; imageKey: string; lease: string; imageError: () => void }
export interface ProductCommunityHeaderView extends PictureView { id: number; title: string }
export interface ProductCommunityPostView extends PictureView { id: number; title: string; contentType: 1 | 2; open: () => void }
export interface ProductCommunityActions { lease: string; retry: () => void; refresh: () => void; more: () => void }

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
function parseNativeQuery(value: unknown): RouteState {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).join(',') !== 'productId') return { state: 'invalid' };
  const raw = (value as Record<string, unknown>).productId;
  if (typeof raw !== 'string') return { state: 'invalid' };
  const target = resolveRegisteredPageRoute(PATH, 'productId=' + raw);
  return target.startsWith(QUERY_PREFIX) ? { state: 'valid', id: Number(target.slice(QUERY_PREFIX.length)) } : { state: 'invalid' };
}
function selectedRoute(raw: string, native: RouteState): RouteState {
  if (!raw) return native;
  // H5's exact raw route is the current authority while the native host may
  // still hold an older onLoad query. Never infer an ID from an unrelated page.
  const route = raw.replace(/^#/u, ''), offset = route.indexOf('?');
  const path = offset < 0 ? route : route.slice(0, offset), query = offset < 0 ? '' : route.slice(offset + 1);
  if (path !== PATH && path !== OLD_PATH) return { state: 'inactive' };
  if (raw.length > 1024) return { state: 'invalid' };
  const target = resolveRegisteredPageRoute(path, query);
  return target.startsWith(QUERY_PREFIX) ? { state: 'valid', id: Number(target.slice(QUERY_PREFIX.length)) } : { state: 'invalid' };
}
function storedStamp() {
  try {
    const token = uni.getStorageSync('uni_token'), uid = uni.getStorageSync('uni_uid');
    if (typeof token !== 'string' && token !== undefined && token !== null
        || typeof uid !== 'number' && typeof uid !== 'string' && uid !== undefined && uid !== null) return null;
    return JSON.stringify([token ?? '', uid ?? '']);
  } catch { return null; }
}
function sameHeader(a: ProductCommunityIdentity | null, b: ProductCommunityIdentity | null) {
  return a === null || b === null ? a === b : a.id === b.id && a.title === b.title && a.reference === b.reference;
}

/** One public counted relation read scoped to the exact displayed product.
 * Authentication is only a local retirement fence: it never changes or
 * enriches the public request. The old product-detail preview API is untouched. */
export function useProductCommunityOverview() {
  const auth = useAuthStore(), route = ref(routeKey()), visible = ref(false), shown = ref(documentShown());
  const productId = ref(0), routeInvalid = ref(false);
  const identity = shallowRef<ProductCommunityIdentity | null>(null), posts = shallowRef<ProductCommunityPost[]>([]);
  const count = ref(0), page = ref(0), loading = ref(false), loaded = ref(false), changed = ref(false), error = ref(''), navigating = ref(false);
  const epoch = ref(0), clock = ref(0), actionRevision = ref(0), failedHeader = ref(false), failedPosts = shallowRef<ReadonlySet<number>>(new Set());
  let native: RouteState = { state: 'invalid' }, disposed = false, listening = false, readRevision = 0, expiryRevision = 0, navigationRevision = 0;
  let requestTimer: Timer | undefined, expiryTimer: Timer | undefined, lastStored = storedStamp();
  const active = () => !disposed && visible.value && shown.value && documentShown() && productId.value > 0 && routeKey() === route.value;
  const capture = (): Scope => ({ uid: auth.uid, token: auth.token, session: auth.sessionVersion, stored: storedStamp(),
    epoch: epoch.value, route: route.value, productId: productId.value });
  const sameActor = (scope: Actor) => auth.uid === scope.uid && auth.token === scope.token
    && auth.sessionVersion === scope.session && storedStamp() === scope.stored;
  const current = (scope: Scope) => active() && epoch.value === scope.epoch && route.value === scope.route
    && productId.value === scope.productId && sameActor(scope);
  const hasMore = computed(() => loaded.value && posts.value.length < count.value && page.value < PRODUCT_COMMUNITY_MAX_PAGE);
  const capped = computed(() => loaded.value && posts.value.length < count.value && page.value >= PRODUCT_COMMUNITY_MAX_PAGE);
  function stopReadTimer() { if (requestTimer !== undefined) clearTimeout(requestTimer); requestTimer = undefined; }
  function stopExpiryTimer() { expiryRevision++; if (expiryTimer !== undefined) clearTimeout(expiryTimer); expiryTimer = undefined; }
  function retire() {
    epoch.value = ++nextEpoch; actionRevision.value++; readRevision++; navigationRevision++;
    stopReadTimer(); stopExpiryTimer(); identity.value = null; posts.value = []; count.value = 0; page.value = 0;
    loading.value = loaded.value = changed.value = navigating.value = false; error.value = '';
    failedHeader.value = false; failedPosts.value = new Set(); clock.value++;
  }
  function scheduleExpiry() {
    stopExpiryTimer(); clock.value++;
    const now = Date.now(), ticket = expiryRevision, scope = capture();
    let nearest = Infinity;
    const consider = (value: number | null) => { if (value !== null && value > now && value < nearest) nearest = value; };
    if (identity.value) consider(identity.value.media.expiresAt);
    for (const post of posts.value) consider(post.media.expiresAt);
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
      error.value = '商品晒单读取超时，请重试';
    }, REQUEST_LIMIT_MS);
    try {
      const result = await apiProductCommunityOverview(scope.productId, next);
      if (!valid()) return;
      if (append && (count.value !== result.count || posts.value.length !== (next - 1) * PRODUCT_COMMUNITY_LIMIT
          || !sameHeader(identity.value, result.product) || result.list.some(row => posts.value.some(old => old.id === row.id)))) {
        retire(); changed.value = true; error.value = '商品晒单已变化，请重新读取'; return;
      }
      if (!append) identity.value = result.product;
      posts.value = append ? [...posts.value, ...result.list] : result.list;
      count.value = result.count; page.value = result.page; loaded.value = true; scheduleExpiry();
    } catch {
      if (valid()) error.value = '商品晒单读取失败，请重试';
    } finally {
      if (valid()) { stopReadTimer(); loading.value = false; actionRevision.value++; }
      // A local persisted identity can change before its storage notification.
      // Retire this otherwise-still-visible obsolete request, not its data.
      if (active() && epoch.value === scope.epoch && !sameActor(scope)) replaceScope();
    }
  }
  function replaceScope() {
    retire(); route.value = routeKey(); shown.value = documentShown(); lastStored = storedStamp();
    const selected = selectedRoute(route.value, native);
    productId.value = selected.state === 'valid' ? selected.id : 0; routeInvalid.value = selected.state === 'invalid';
    const ticket = epoch.value;
    void nextTick(() => {
      if (ticket === epoch.value && active() && !loaded.value && !loading.value && !error.value) {
        lastStored = storedStamp(); void load();
      }
    });
  }
  function open(post: ProductCommunityPost, scope: Scope) {
    if (!current(scope) || !posts.value.includes(post) || navigating.value) return;
    const ticket = ++navigationRevision; navigating.value = true; actionRevision.value++;
    const fail = () => {
      if (ticket === navigationRevision && current(scope)) {
        navigating.value = false; actionRevision.value++;
        uni.showToast({ title: '晒单页面未打开，请重试', icon: 'none' });
      }
    };
    const url = post.contentType === 2 ? '/pages/discover/discoverVideo/index?id=' + post.id : '/pages/discover/workspace?id=' + post.id;
    try { uni.navigateTo({ url, fail }); } catch { fail(); }
  }
  const header = computed<ProductCommunityHeaderView | null>(() => {
    void clock.value; const selected = identity.value, scope = capture();
    if (!selected || !active()) return null;
    const image = failedHeader.value ? '' : walletRecommendationImage(selected.media), lease = 'header:' + scope.epoch + ':' + selected.id;
    return { id: selected.id, title: selected.title, image, lease, imageKey: lease + ':' + (image ? 'image' : 'empty'),
      imageError: () => {
        if (!current(scope) || identity.value !== selected || !image || failedHeader.value || walletRecommendationImage(selected.media) !== image) return;
        failedHeader.value = true;
      },
    };
  });
  const list = computed<ProductCommunityPostView[]>(() => {
    void clock.value; const scope = capture(), now = Date.now();
    if (!active()) return [];
    return posts.value.map(post => {
      const lease = 'post:' + scope.epoch + ':' + post.id;
      const image = !failedPosts.value.has(post.id) ? walletRecommendationImage(post.media, now) : '';
      return { id: post.id, title: post.title, contentType: post.contentType, image, lease, imageKey: lease + ':' + (image ? 'image' : 'empty'),
        imageError: () => {
          if (!current(scope) || !posts.value.includes(post) || !image || failedPosts.value.has(post.id)
              || walletRecommendationImage(post.media) !== image) return;
          failedPosts.value = new Set([...failedPosts.value, post.id]);
        },
        open: () => open(post, scope),
      };
    });
  });
  const actions = computed<ProductCommunityActions[]>(() => {
    const scope = capture(), attempt = actionRevision.value;
    const valid = () => current(scope) && actionRevision.value === attempt && !loading.value && !navigating.value;
    return [{ lease: 'action:' + scope.epoch + ':' + attempt,
      retry: () => { if (valid() && error.value) void load(page.value > 0 && !changed.value); },
      refresh: () => { if (valid()) void load(); },
      more: () => { if (valid() && !error.value && hasMore.value) void load(true); },
    }];
  });
  function routeChanged() { if (visible.value && !disposed) replaceScope(); }
  function storageChanged() {
    if (visible.value && !disposed && (lastStored !== storedStamp() || route.value !== routeKey() || shown.value !== documentShown())) replaceScope();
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
  const unwatch = watch(() => [auth.uid, auth.token, auth.sessionVersion], () => { if (visible.value && !disposed) replaceScope(); }, { flush: 'sync' });
  onLoad(value => { native = parseNativeQuery(value); if (visible.value && !disposed) replaceScope(); });
  onShow(() => { if (!disposed) { visible.value = true; listen(); replaceScope(); } });
  function hide() { visible.value = false; retire(); unlisten(); }
  function dispose() { if (!disposed) { disposed = true; hide(); unwatch(); } }
  onHide(hide); onUnload(dispose); onScopeDispose(dispose);
  onReachBottom(() => { if (active() && !error.value && hasMore.value) void load(true); });
  return { header, list, count, page, loading, loaded, changed, error, routeInvalid, navigating, hasMore, capped, actions };
}
