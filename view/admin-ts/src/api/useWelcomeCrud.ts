import { computed, getCurrentScope, onScopeDispose, shallowRef } from 'vue';
import { createWelcomeCrudClient, type WelcomeClientState } from '@/utils/welcomeCrudProtocol';
import { createWelcomeCrudTransport } from './welcomeCrudTransport';
import { createWelcomeSessionEpoch } from './welcomeSessionEpoch';
import { getWelcomeRouterGate } from './welcomeRouterBridge';
import { createWelcomePendingStore, welcomeWireFingerprint, type PendingStore } from '@/utils/welcomePendingStore';

/** The owner retains the original request only for manual retry in this window.
 * Minimal IndexedDB metadata supports read-only recovery after reload or in
 * another tab; it cannot reconstruct the request or prove physical durability. */
function createOwner(target: Window, initialMode: boolean) {
  const gate = getWelcomeRouterGate(target);
  const routeVersion = shallowRef(0);
  let invalidate = () => {};
  let checkRoute = () => {};
  const epoch = createWelcomeSessionEpoch(target, () => invalidate());
  // Recheck before transport delivers a response to the protocol; otherwise a
  // silent pushState could let the protocol discard a pending write first.
  const transport = createWelcomeCrudTransport(() => { checkRoute(); return epoch.current(); });
  // Unsupported/private browsing storage is a hard failure on use, never a
  // fallback to localStorage or a write without a committed reservation.
  let pendingStore: PendingStore;
  try { pendingStore = createWelcomePendingStore(target.indexedDB, target.navigator.locks); }
  catch {
    const unavailable = async (): Promise<never> => { throw new Error('welcome_pending_unavailable'); };
    pendingStore = { exclusive: async <T>(_work: () => Promise<T>): Promise<T> => unavailable(), load: unavailable, reserve: unavailable, assertMatch: unavailable, completeMatching: unavailable, reconcileConfirmed: unavailable, clearVoided: unavailable, listHistory: unavailable };
  }
  const client = createWelcomeCrudClient({ currentSession: transport.currentSession, request: transport.request,
    newRequestId: () => target.crypto.randomUUID(), newOwnerNonce: () => target.crypto.randomUUID(), pendingStore,
    fingerprint: wire => welcomeWireFingerprint(wire, target.crypto.subtle) });
  const state = shallowRef<WelcomeClientState>(client.state());
  const realMode = shallowRef(initialMode);
  const isPreview = () => import.meta.env.DEV && new URLSearchParams(target.location.search).get('preview') === '1';
  const preview = shallowRef(isPreview());
  let modeVersion = 0;
  const refresh = () => { state.value = client.state(); };
  invalidate = () => { transport.invalidateSession(); client.invalidateSession(); refresh(); };
  const modeChanged = () => { modeVersion++; invalidate(); };
  const notifyRouteChange = () => {
    const next = isPreview();
    if (next !== preview.value) { preview.value = next; modeChanged(); }
  };
  checkRoute = notifyRouteChange;
  const updateMode = (next: boolean) => {
    if (typeof next !== 'boolean') throw new Error('welcome_live_mode_unavailable');
    if (next !== realMode.value) { realMode.value = next; modeChanged(); }
  };
  target.addEventListener('popstate', notifyRouteChange);
  // The window owner outlives component teardown; every router attempt revokes
  // existing handles before navigation can settle, including aborted attempts.
  gate.subscribe(() => { routeVersion.value++; modeChanged(); });
  const live = () => { void routeVersion.value; return realMode.value && !preview.value && gate.allowed(); };
  const checkLive = () => { if (!live()) throw new Error('welcome_live_mode_unavailable'); };
  const call = async <T>(action: () => Promise<T>, isDisposed: () => boolean): Promise<T> => {
    notifyRouteChange(); checkLive();
    if (isDisposed()) throw new Error('welcome_completion_stale');
    const captured = modeVersion;
    try {
      const result = action(); refresh();
      const value = await result;
      notifyRouteChange();
      if (captured !== modeVersion || isDisposed()) throw new Error('welcome_completion_stale');
      checkLive();
      return value;
    } finally { notifyRouteChange(); refresh(); }
  };
  const prepare = (action: () => void, isDisposed: () => boolean) => {
    notifyRouteChange(); checkLive();
    if (isDisposed()) throw new Error('welcome_completion_stale');
    try { action(); } finally { refresh(); }
  };
  return { state, realMode, preview, client, call, prepare, updateMode, notifyRouteChange, live, invalidateScope: epoch.invalidate };
}

// Retain the exact owner across HMR and component remounts. Never discard
// an unresolved request as a side effect of route/component cleanup.
const ownerKey = Symbol.for('cinashop.welcome.route-owner.v1');
type OwnerWindow = Window & { [ownerKey]?: ReturnType<typeof createOwner> };
function windowOwner(target: Window, initialMode: boolean): ReturnType<typeof createOwner> {
  const holder = target as OwnerWindow;
  const d = Object.getOwnPropertyDescriptor(holder, ownerKey);
  if (d) { if (!('value' in d) || !d.value) throw new Error('welcome_owner_invalid'); return d.value as ReturnType<typeof createOwner>; }
  const owner = createOwner(target, initialMode);
  Object.defineProperty(holder, ownerKey, { value: owner, writable: false, configurable: false, enumerable: false });
  return owner;
}

/** Source-only Vue bridge. The actual route owner must call notifyRouteChange
 * on router-driven query changes (pushState emits no popstate) and updateMode
 * whenever the app's real-mode eligibility changes. Neither flag is authority. */
export function useWelcomeCrud(options: { readonly realMode: boolean; readonly target?: Window }) {
  const target = options.target ?? window;
  const current = windowOwner(target, options.realMode);
  current.updateMode(options.realMode); current.notifyRouteChange();
  const disposed = shallowRef(false);
  const isDisposed = () => disposed.value;
  const requireAttached = () => { if (disposed.value) throw new Error('welcome_completion_stale'); };
  const hiddenState: WelcomeClientState = Object.freeze({ phase: 'invalidated', detail: null, receipt: null, pending: null, error: 'welcome_owner_disposed' });
  const state = computed<WelcomeClientState>(() => disposed.value ? hiddenState : current.state.value);
  const canStart = computed(() => !disposed.value && current.live() && current.state.value.phase === 'ready' && !current.state.value.pending);
  const canRetry = computed(() => !disposed.value && current.live() && current.state.value.phase === 'uncertain' && !!current.state.value.pending);
  const canRecover = computed(() => !disposed.value && current.live() && !['loading','submitting','prepared','awaiting-ack'].includes(current.state.value.phase));
  function dispose() { disposed.value = true; }
  if (getCurrentScope()) onScopeDispose(dispose);
  return Object.freeze({
    state, canStart, canRetry, canRecover,
    loadContext: () => current.call(current.client.loadContext, isDisposed),
    loadDetail: (id: number, expectedScope?: string) => current.call(() => current.client.loadDetail(id, expectedScope), isDisposed),
    readReceiptDetail: () => current.call(current.client.readReceiptDetail, isDisposed),
    prepareCreate: (body: unknown) => current.prepare(() => current.client.prepareCreate(body), isDisposed),
    prepareUpdate: (body: unknown) => current.prepare(() => current.client.prepareUpdate(body), isDisposed),
    prepareDelete: () => current.prepare(current.client.prepareDelete, isDisposed),
    discardPrepared: () => current.prepare(current.client.discardPrepared, isDisposed),
    submit: () => current.call(current.client.submit, isDisposed),
    retry: () => current.call(current.client.retry, isDisposed),
    recover: () => current.call(current.client.recover, isDisposed),
    history: () => current.call(current.client.history, isDisposed),
    voidReservation: () => current.call(current.client.voidReservation, isDisposed),
    acknowledgeReceipt: () => current.call(current.client.acknowledgeReceipt, isDisposed),
    updateMode: (value: boolean) => { requireAttached(); current.updateMode(value); },
    notifyRouteChange: () => { requireAttached(); current.notifyRouteChange(); },
    invalidateScope: () => { requireAttached(); current.invalidateScope(); }, dispose,
  });
}
