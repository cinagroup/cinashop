/** A view publication guard, never a server authority or request cancellation.
 * The caller's context includes observed session/route/filter generations. */
export function createLatestResultGate(context: () => string | null) {
  let version = 0;
  let disposed = false;
  return Object.freeze({
    begin() {
      const capturedVersion = ++version;
      const capturedContext = context();
      return Object.freeze({
        mayPublish: () => !disposed && capturedContext !== null &&
          capturedVersion === version && context() === capturedContext,
      });
    },
    invalidate() { version++; },
    dispose() { disposed = true; version++; },
  });
}
