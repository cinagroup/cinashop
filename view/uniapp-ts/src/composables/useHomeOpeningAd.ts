import { computed, nextTick, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { apiOpenAdv } from '@/api/legacyContent';
import { API_BASE } from '@/utils/request';
import { decodeOpenAdv, openingAdTabTarget, type OpenAdvPresentationConfig } from '@/utils/openingAd';

type Card = Extract<OpenAdvPresentationConfig, { kind: 'pic' }>['cards'][number];
type Timer = ReturnType<typeof setTimeout>;
const MARKER = 'cinashop_open_adv_last';
const REQUEST_LIMIT_MS = 4_000;
const VIDEO_START_LIMIT_MS = 3_000;
let memoryLastShown = 0;
let nextPresentationId = 0, nextFrameId = 0;
function routeHash(): string {
  // #ifdef H5
  if (typeof window !== 'undefined') return window.location?.hash ?? '';
  // #endif
  return '';
}
function homeRoute(value: string): boolean {
  const path = value.replace(/^#/, '').split('?')[0];
  return path === '' || path === '/' || path === '/pages/index/index';
}
function documentShown(): boolean {
  // #ifdef H5
  if (typeof document !== 'undefined') return document.visibilityState !== 'hidden';
  // #endif
  return true;
}
function marker(value: unknown, now: number): number {
  const number = typeof value === 'string' && /^[1-9]\d{0,15}$/u.test(value) && value === value.trim() ? Number(value) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) && number > 0 && number <= now ? number : 0;
}
function previousPresentation(now: number): number {
  let stored = 0;
  try { stored = marker(uni.getStorageSync(MARKER), now); } catch { /* Optional device preference. */ }
  return Math.max(stored, marker(memoryLastShown, now));
}
function remember() {
  const now = Date.now();
  memoryLastShown = now;
  try { uni.setStorageSync(MARKER, now); } catch { /* Keep only the timestamp in memory. */ }
}

interface PicturePresentation { kind: 'pic'; cards: readonly Card[] }
interface VideoPresentation { kind: 'video'; source: string; videoId: string }
export interface OpeningAdFrame {
  lease: number;
  index: number;
  current: () => boolean;
  close: () => void;
  select: (index: number) => void;
  change: (event: unknown) => void;
  follow: (position: number) => void;
  imageError: (position: number) => void;
  videoError: () => void;
  videoPlay: () => boolean;
  bindPause: (pause: () => void) => () => void;
}
export type HomeOpeningAdPresentation = (PicturePresentation | VideoPresentation) & {
  lease: number; frame: OpeningAdFrame;
};
interface RequestScope { generation: number; route: string }
interface ShownScope extends RequestScope {
  lease: number; deadline: number; displayed: boolean; played: boolean;
}

/** One anonymous start-up discovery per mounted home; interrupted requests
 * may be abandoned and re-evaluated on the next visible home scope. No
 * marketing payload or actor data is persisted. */
export function useHomeOpeningAd(options: { active: () => boolean; interacted: () => boolean; markInteraction: () => void }) {
  const route = ref(routeHash()), documentVisible = ref(documentShown());
  const settled = ref(false), remaining = ref(0);
  const presentation = shallowRef<HomeOpeningAdPresentation | null>(null);
  const showing = computed(() => !!presentation.value);
  let disposed = false, definitive = false, generation = 0;
  let pending: RequestScope | null = null, shown: ShownScope | null = null;
  let pendingTimer: Timer | undefined, deadlineTimer: Timer | undefined, countdownTimer: Timer | undefined, videoTimer: Timer | undefined;
  let videoPause: (() => void) | undefined;
  const active = () => !disposed && options.active() && documentVisible.value && homeRoute(route.value);
  const exactScope = (scope: RequestScope) => active() && documentShown() && generation === scope.generation
    && route.value === scope.route && routeHash() === scope.route;
  const currentRequest = (scope: RequestScope) => pending === scope && exactScope(scope) && !options.interacted();
  const currentPresentation = (scope: ShownScope) => shown === scope && exactScope(scope)
    && presentation.value?.lease === scope.lease && Date.now() < scope.deadline && !options.interacted();
  const currentFrame = (scope: ShownScope, ticket: number) => currentPresentation(scope) && presentation.value?.frame.lease === ticket;
  function stopPending() {
    if (pendingTimer !== undefined) clearTimeout(pendingTimer);
    pendingTimer = undefined; pending = null;
  }
  function stopPresentation() {
    if (countdownTimer !== undefined) clearTimeout(countdownTimer);
    if (deadlineTimer !== undefined) clearTimeout(deadlineTimer);
    if (videoTimer !== undefined) clearTimeout(videoTimer);
    countdownTimer = deadlineTimer = videoTimer = undefined;
    // Retire the lease before invoking native pause (which can emit an event).
    shown = null; remaining.value = 0;
    const pause = videoPause; videoPause = undefined;
    try { pause?.(); } catch { /* Native video is optional. */ }
    presentation.value = null;
  }
  function retire() {
    generation++; stopPending(); stopPresentation();
    settled.value = definitive;
  }
  function finish() {
    definitive = true; stopPending(); stopPresentation(); settled.value = true;
  }
  function displayed(scope: ShownScope) {
    if (scope.displayed) return;
    scope.displayed = true; definitive = true; remember();
  }
  function dismiss(scope: ShownScope, ticket?: number) {
    if (!currentPresentation(scope) || (ticket !== undefined && !currentFrame(scope, ticket))) return;
    displayed(scope); finish();
  }
  function updateCountdown(scope: ShownScope) {
    if (shown !== scope || !exactScope(scope) || options.interacted()) return;
    const left = scope.deadline - Date.now();
    if (left <= 0) { finish(); return; }
    // Use the admission deadline, not a count of delayed timer callbacks.
    // Never extend the visible count if the wall clock moves backwards.
    remaining.value = Math.min(remaining.value, Math.ceil(left / 1_000));
    countdownTimer = setTimeout(() => updateCountdown(scope), Math.min(left, 250));
  }
  function picture(scope: ShownScope, cards: readonly Card[], index: number): HomeOpeningAdPresentation {
    const ticket = ++nextFrameId;
    function select(next: number) {
      if (!currentFrame(scope, ticket) || !Number.isSafeInteger(next) || next < 0 || next >= cards.length || next === index) return;
      presentation.value = picture(scope, cards, next);
    }
    const frame: OpeningAdFrame = {
      lease: ticket, index, current: () => currentFrame(scope, ticket),
      close: () => dismiss(scope, ticket),
      select,
      change: event => {
        const detail = (event as { detail?: { source?: unknown; current?: unknown } } | null)?.detail;
        // Uni reports programmatic selection with empty source; only a real
        // manual swipe can select another slide from a native change event.
        if (detail?.source === 'touch' && typeof detail.current === 'number') select(detail.current);
      },
      follow: position => {
        const card = cards[index];
        if (!currentFrame(scope, ticket) || !card || card.position !== position || !card.target) return;
        displayed(scope);
        // Block the second automatic modal before retiring this explicit
        // outgoing action. The target is an already admitted registry route.
        options.markInteraction(); finish();
        if (openingAdTabTarget(card.target)) uni.switchTab({ url: card.target });
        else uni.navigateTo({ url: card.target });
      },
      imageError: position => {
        if (!currentFrame(scope, ticket) || cards[index]?.position !== position) return;
        const rest = cards.filter(card => card.position !== position);
        if (!rest.length) { finish(); return; }
        presentation.value = picture(scope, rest, Math.min(index, rest.length - 1));
      },
      videoError: () => {}, videoPlay: () => false, bindPause: () => () => {},
    };
    return { kind: 'pic', lease: scope.lease, cards, frame };
  }
  function video(scope: ShownScope, source: string): HomeOpeningAdPresentation {
    const ticket = ++nextFrameId;
    const frame: OpeningAdFrame = {
      lease: ticket, index: 0, current: () => currentFrame(scope, ticket), close: () => dismiss(scope, ticket),
      select: () => {}, change: () => {}, follow: () => {}, imageError: () => {},
      videoError: () => { if (currentFrame(scope, ticket)) finish(); },
      videoPlay: () => {
        if (!currentFrame(scope, ticket)) return false;
        scope.played = true;
        if (videoTimer !== undefined) clearTimeout(videoTimer);
        videoTimer = undefined;
        return true;
      },
      bindPause: pause => {
        if (!currentFrame(scope, ticket)) { pause(); return () => {}; }
        videoPause = pause;
        return () => { if (videoPause === pause) videoPause = undefined; };
      },
    };
    return { kind: 'video', lease: scope.lease, source, videoId: 'home-opening-video-' + scope.lease, frame };
  }
  function admit(request: RequestScope, config: OpenAdvPresentationConfig) {
    const scope: ShownScope = { ...request, lease: ++nextPresentationId, deadline: Date.now() + config.durationMs, displayed: false, played: false };
    stopPending();
    shown = scope; remaining.value = Math.ceil(config.durationMs / 1_000);
    presentation.value = config.kind === 'pic' ? picture(scope, config.cards, 0) : video(scope, config.source);
    if (shown !== scope || !exactScope(scope) || options.interacted()) { if (shown === scope) retire(); return; }
    settled.value = true;
    // A bounded independent timer also prevents wall-clock correction from
    // extending the modal; the visible count derives from its absolute deadline.
    deadlineTimer = setTimeout(() => { if (shown === scope && exactScope(scope)) finish(); }, config.durationMs);
    countdownTimer = setTimeout(() => updateCountdown(scope), Math.min(config.durationMs, 250));
    if (config.kind === 'video') {
      // Not all native autoplay denials emit an error or pause event.
      videoTimer = setTimeout(() => {
        if (currentPresentation(scope) && !scope.played) finish();
      }, Math.min(VIDEO_START_LIMIT_MS, config.durationMs));
    }
    void nextTick(() => {
      // Config received is not the same as a visible/admitted presentation.
      if (currentPresentation(scope)) displayed(scope);
    });
  }
  async function discover() {
    if (!active() || definitive || pending || shown || options.interacted()) return;
    const scope: RequestScope = { generation, route: route.value };
    if (!exactScope(scope)) return;
    pending = scope; settled.value = false;
    pendingTimer = setTimeout(() => { if (currentRequest(scope)) finish(); }, REQUEST_LIMIT_MS);
    try {
      const raw: unknown = await apiOpenAdv();
      if (!currentRequest(scope)) return;
      const config = decodeOpenAdv(raw, API_BASE);
      if (!config) { finish(); return; }
      const now = Date.now(), previous = previousPresentation(now);
      if (previous && config.intervalMs > 0 && now - previous < config.intervalMs) { finish(); return; }
      admit(scope, config);
    } catch { if (currentRequest(scope)) finish(); }
  }
  function boundaryChanged() {
    retire();
    if (active()) {
      const ticket = generation;
      void nextTick(() => { if (generation === ticket) void discover(); });
    }
  }
  // A rapid away-and-back can queue a notification after the raw route or
  // visibility has already returned to its prior value. Treat the notification
  // itself as a boundary even if the latest snapshot is equal (ABA).
  function updateRoute() {
    const observed = routeHash();
    if (route.value === observed) boundaryChanged(); else route.value = observed;
  }
  function visibilityChanged() {
    const observed = documentShown();
    if (documentVisible.value === observed) boundaryChanged(); else documentVisible.value = observed;
  }
  const stopBoundary = watch([active, route, documentVisible], boundaryChanged, { immediate: true, flush: 'sync' });
  const stopInteraction = watch(options.interacted, value => { if (value) finish(); }, { flush: 'sync' });
  // #ifdef H5
  if (typeof window !== 'undefined') window.addEventListener('hashchange', updateRoute);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibilityChanged);
  // #endif
  function dispose() {
    if (disposed) return;
    disposed = true; retire(); stopBoundary(); stopInteraction();
    // #ifdef H5
    if (typeof window !== 'undefined') window.removeEventListener('hashchange', updateRoute);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibilityChanged);
    // #endif
  }
  onScopeDispose(dispose);
  return { presentation, remaining, settled, showing, dispose };
}
