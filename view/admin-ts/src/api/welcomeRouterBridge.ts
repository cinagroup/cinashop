import type {Router, RouteLocationNormalized} from 'vue-router';

/** Window-lifetime routing guard. It is UI isolation, not authentication or
 * authorization; the server still validates actor, scope and configuration. */
export interface WelcomeRouterGate {
  readonly router: Router;
  allowed(): boolean;
  getState(): Readonly<{version:number;eligible:boolean;navigating:boolean}>;
  beginPageLeave(to: RouteLocationNormalized): void;
  subscribe(listener: () => void): () => void;
}
const registryKey = Symbol.for('cinashop.welcome.route-gate.v1');
const previewKey = Symbol.for('cinashop.welcome.catalog-preview.v1');
type PreviewState = { known: boolean; everPreview: boolean; notify?: () => void };
function previewState(target: Window): PreviewState {
  const d = Object.getOwnPropertyDescriptor(target, previewKey);
  if (d) { if (!('value' in d) || !d.value) throw new Error('welcome_preview_registry_invalid'); return d.value as PreviewState; }
  const state: PreviewState = { known: false, everPreview: false };
  Object.defineProperty(target, previewKey, { value: state, writable: false, configurable: false, enumerable: false });
  return state;
}
/** Call exactly from enterpriseWechat.ts immediately after its actual
 * module-level previewMode is computed. Unknown is ineligible; true is sticky
 * for this window because the API caches preview mode for module lifetime. */
export function noteEnterpriseWechatPreviewCache(actualCachedPreview: boolean, target: Window = window): void {
  if (typeof actualCachedPreview !== 'boolean') throw new Error('welcome_preview_mode_invalid');
  const p = previewState(target); const changed = !p.known || (actualCachedPreview && !p.everPreview);
  p.known = true; p.everPreview ||= actualCachedPreview;
  if (changed) p.notify?.();
}
type RegisteredWindow = Window & { [registryKey]?: WelcomeRouterGate };

/** Install exactly once immediately after createRouter and before any existing
 * beforeEach, before router installation and before creating a welcome owner.
 * Hooks remain for the router/window lifetime: component teardown must never
 * discard a previously dispatched but unresolved request. */
export function installWelcomeRouterBridge(router: Router, target: Window = window): WelcomeRouterGate {
  const holder = target as RegisteredWindow;
  const previous = Object.getOwnPropertyDescriptor(holder, registryKey);
  if (previous) {
    if (!('value' in previous) || !previous.value || previous.value.router !== router) throw new Error('welcome_router_already_bound');
    return previous.value as WelcomeRouterGate;
  }
  const catalogPreview = previewState(target);
  const initialPreview = import.meta.env.DEV && new URLSearchParams(target.location.search).get('preview') === '1';
  const listeners = new Set<() => void>();
  let latest: RouteLocationNormalized | null = null;
  let sawAfter = false, poisoned = false, version = 0;
  const notify = () => {
    version++;
    for (const listener of listeners) {
      try { listener(); } catch { poisoned = true; }
    }
  };
  catalogPreview.notify = notify;
  const queryPreview = (path: string): boolean => {
    try { return import.meta.env.DEV && new URL(path, 'http://welcome.invalid').searchParams.get('preview') === '1'; }
    catch { poisoned = true; return true; }
  };
  const gate: WelcomeRouterGate = Object.freeze({
    router,
    allowed(): boolean {
      try {
        const current = router.currentRoute.value;
        return !poisoned && sawAfter && latest === null && catalogPreview.known && !catalogPreview.everPreview && !initialPreview &&
          current.name === 'operations-work' && current.path === '/operations/work' && target.location.pathname === '/operations/work' &&
          !queryPreview(current.fullPath) &&
          !(import.meta.env.DEV && new URLSearchParams(target.location.search).get('preview') === '1') &&
          !!target.localStorage.getItem('admin_token');
      } catch { poisoned = true; return false; }
    },
    getState() { return Object.freeze({version,eligible:gate.allowed(),navigating:latest!==null}); },
    beginPageLeave(to: RouteLocationNormalized): void {
      if (!to || typeof to !== 'object') { poisoned = true; notify(); throw new Error('welcome_route_invalid'); }
      latest = to; notify();
    },
    subscribe(listener: () => void): () => void {
      if (typeof listener !== 'function') throw new Error('welcome_router_listener_invalid');
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  });
  Object.defineProperty(holder, registryKey, { value: gate, writable: false, configurable: false, enumerable: false });
  // No asynchronous work and no condition based on the final destination:
  // aborted/redirected attempts also revoke any pre-existing intent.
  router.beforeEach((to) => { latest = to; notify(); return true; });
  router.afterEach((to) => {
    // Redirects do not call afterEach for the original route; redirectedFrom
    // retains its identity. Never clear a newer unrelated pending navigation.
    let candidate: unknown = to;
    const visited = new Set<object>();
    while (candidate && typeof candidate === 'object' && !visited.has(candidate)) {
      visited.add(candidate);
      if (candidate === latest) { latest = null; break; }
      candidate = (candidate as { readonly redirectedFrom?: unknown }).redirectedFrom;
    }
    sawAfter = true; notify();
  });
  router.onError(() => { poisoned = true; notify(); });
  // Window-lifetime listener set; one installation per window/router. Scope
  // changes also invalidate page-level async reads subscribed to this gate.
  target.addEventListener('admin-session-changed', notify);
  target.addEventListener('storage', notify);
  target.addEventListener('popstate', notify);
  return gate;
}

export function getWelcomeRouterGate(target: Window = window): WelcomeRouterGate {
  const d = Object.getOwnPropertyDescriptor(target, registryKey);
  if (!d || !('value' in d) || !d.value) throw new Error('welcome_router_not_installed');
  return d.value as WelcomeRouterGate;
}

/** Call synchronously in the owned page's onBeforeRouteLeave guard, passing
 * Vue Router's exact `to` object so aborted/redirected attempts can settle. */
export function noteWelcomePageLeave(to: RouteLocationNormalized, target: Window = window): void {
  getWelcomeRouterGate(target).beginPageLeave(to);
}
