import { nextTick, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { readHomeCouponDiscovery, type HomeCouponCard, type HomeCouponKind } from '@/api/homeCouponDiscovery';

const DAY_MS = 86_400_000, SHANGHAI_MS = 8 * 3_600_000;
export const homeCouponDay = (now = Date.now()) => new Date(now + SHANGHAI_MS).toISOString().slice(0, 10);
const untilNextDay = () => DAY_MS - (Date.now() + SHANGHAI_MS) % DAY_MS;
const markerKey = (uid: number, kind: HomeCouponKind) => 'cinashop_home_coupon_presented_v1_' + kind + '_' + uid;
const memoryMarkers = new Map<string, string>();
function remembered(uid: number, kind: HomeCouponKind, day: string): boolean {
  const key = markerKey(uid, kind), value = kind === 'daily' ? day : 'shown';
  if (memoryMarkers.get(key) === value) return true;
  try { return uni.getStorageSync(key) === value; } catch { return false; }
}
function remember(uid: number, kind: HomeCouponKind, day: string) {
  const key = markerKey(uid, kind), value = kind === 'daily' ? day : 'shown';
  // Bounded in-memory fallback if storage is unavailable. Never store tokens,
  // coupon IDs, issue content, eligibility results or negative responses.
  if (!memoryMarkers.has(key) && memoryMarkers.size >= 256) memoryMarkers.delete(memoryMarkers.keys().next().value!);
  memoryMarkers.set(key, value);
  try { uni.setStorageSync(key, value); } catch { /* A display preference must not impede browsing. */ }
}
function routeHash() {
  // #ifdef H5
  if (typeof window !== 'undefined') return window.location?.hash ?? '';
  // #endif
  return '';
}
function homeRoute(value: string) {
  const path = value.replace(/^#/, '').split('?')[0];
  return path === '' || path === '/' || path === '/pages/index/index';
}
function documentShown() {
  // #ifdef H5
  if (typeof document !== 'undefined') return document.visibilityState !== 'hidden';
  // #endif
  return true;
}

export interface HomeCouponPresentation { kind: HomeCouponKind; count: number; cards: HomeCouponCard[] }
interface Scope { uid: number; token: string; session: number; day: string; route: string; revision: number }

/** The actual homepage arbitrates when automatic marketing may be presented.
 * Only a rendered invitation is remembered; reads and negative results are not. */
export function useHomeCouponDiscovery(options: { active: () => boolean; ready: () => boolean }) {
  const auth = useAuthStore(), route = ref(routeHash()), documentVisible = ref(documentShown()), day = ref(homeCouponDay());
  const presentation = shallowRef<HomeCouponPresentation | null>(null);
  const loading = ref(false);
  let disposed = false, revision = 0, scheduled = 0, attempted = false;
  let shownScope: Scope | null = null, dayTimer: ReturnType<typeof setTimeout> | undefined;
  const signed = () => !!auth.token && Number.isSafeInteger(auth.uid) && auth.uid > 0;
  const active = () => !disposed && options.active() && documentVisible.value && homeRoute(route.value);
  const ready = () => active() && options.ready() && signed();
  function capture(): Scope {
    return { uid: auth.uid, token: auth.token, session: auth.sessionVersion, day: day.value, route: route.value, revision };
  }
  const current = (scope: Scope) => ready() && documentShown() && revision === scope.revision && route.value === scope.route
    && routeHash() === scope.route && homeCouponDay() === scope.day && day.value === scope.day
    && auth.uid === scope.uid && auth.token === scope.token && auth.sessionVersion === scope.session;
  function reset() {
    revision++; scheduled++; attempted = false; shownScope = null; presentation.value = null; loading.value = false;
  }
  function updateDay() { const value = homeCouponDay(); if (day.value !== value) day.value = value; }
  function scheduleDay() {
    if (dayTimer !== undefined) clearTimeout(dayTimer);
    dayTimer = undefined;
    if (active() && signed()) {
      dayTimer = setTimeout(() => { dayTimer = undefined; if (active()) { updateDay(); scheduleDay(); } }, Math.max(1, untilNextDay() + 1));
    }
  }
  function schedule() {
    const request = ++scheduled;
    // Pinia's login action updates several fields synchronously; bind the
    // completed identity in the next tick instead of dispatching under a
    // transient combination of previous and next account fields.
    void nextTick(() => {
      if (request !== scheduled || !ready() || attempted) return;
      updateDay();
      if (request === scheduled && ready()) void discover(capture());
    });
  }
  async function present(scope: Scope, kind: HomeCouponKind, cards: HomeCouponCard[]) {
    if (!current(scope) || !cards.length || remembered(scope.uid, kind, scope.day)) return false;
    const shown = { kind, count: cards.length, cards: cards.slice(0, 10) };
    shownScope = scope; presentation.value = shown;
    await nextTick();
    // A deferred result that was cleared before Vue could present it must not
    // consume today's prompt (nor the newcomer's one presentation).
    if (current(scope) && presentation.value === shown) remember(scope.uid, kind, scope.day);
    return true;
  }
  async function newcomer(scope: Scope) {
    if (!current(scope) || remembered(scope.uid, 'newcomer', scope.day)) return;
    loading.value = true;
    try {
      const result = await readHomeCouponDiscovery('newcomer', scope.token);
      if (current(scope) && result.show && result.cards.length) await present(scope, 'newcomer', result.cards);
    } catch { /* Optional discovery failure must never change session or page navigation. */ }
    finally { if (current(scope)) loading.value = false; }
  }
  async function discover(scope: Scope) {
    if (!current(scope) || attempted) return;
    attempted = true;
    if (remembered(scope.uid, 'daily', scope.day)) { await newcomer(scope); return; }
    loading.value = true;
    try {
      const result = await readHomeCouponDiscovery('daily', scope.token);
      if (!current(scope)) return;
      if (result.cards.length && await present(scope, 'daily', result.cards)) return;
      // A legitimate empty result or an already presented daily invitation
      // allows the independently eligible newcomer discovery.
      if (current(scope)) await newcomer(scope);
    } catch { /* Invalid/failed daily result is not proof of a presentation. */ }
    finally { if (current(scope)) loading.value = false; }
  }
  function close() {
    const coupon = presentation.value, scope = shownScope;
    if (!coupon || !scope || !current(scope)) return;
    remember(scope.uid, coupon.kind, scope.day); presentation.value = null; shownScope = null;
    if (coupon.kind === 'daily') void newcomer(scope);
  }
  function browse() {
    const popup = presentation.value, scope = shownScope;
    if (!popup || !scope || !current(scope)) return;
    remember(scope.uid, popup.kind, scope.day); presentation.value = null; shownScope = null;
    // Navigation is deliberately the only action. The existing centre owns
    // all actual claims; there is no automatic newcomer fallback while leaving.
    uni.navigateTo({ url: '/pages/user/couponCenter' });
  }
  function updateRoute() { route.value = routeHash(); }
  function visibilityChanged() { documentVisible.value = documentShown(); }
  const stopBoundary = watch([active, route, day, () => auth.uid, () => auth.token, () => auth.sessionVersion], () => {
    reset(); updateDay(); scheduleDay(); schedule();
  }, { immediate: true, flush: 'sync' });
  const stopReady = watch(() => options.ready(), value => { if (!value) reset(); else schedule(); }, { flush: 'sync' });
  // #ifdef H5
  if (typeof window !== 'undefined') window.addEventListener('hashchange', updateRoute);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibilityChanged);
  // #endif
  function dispose() {
    if (disposed) return; disposed = true; reset(); stopBoundary(); stopReady();
    if (dayTimer !== undefined) clearTimeout(dayTimer);
    dayTimer = undefined;
    // #ifdef H5
    if (typeof window !== 'undefined') window.removeEventListener('hashchange', updateRoute);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibilityChanged);
    // #endif
  }
  onScopeDispose(dispose);
  return { presentation, loading, close, browse, dispose };
}
