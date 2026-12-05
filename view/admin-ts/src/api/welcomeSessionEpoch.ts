/** Client-side isolation only; actual corp/actor authority stays server-side. */
export function createWelcomeSessionEpoch(target: Window, changed: () => void) {
  let value = 0, disposed = false;
  const bump = () => {
    if (disposed) return;
    value++;
    changed();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea === target.localStorage && (event.key === null || event.key === 'admin_token' || event.key === 'admin_session')) bump();
  };
  target.addEventListener('admin-session-changed', bump);
  target.addEventListener('storage', onStorage);
  return Object.freeze({
    current: () => value,
    /** Call when the owning application learns of an additional scope change. */
    invalidate: bump,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      target.removeEventListener('admin-session-changed', bump);
      target.removeEventListener('storage', onStorage);
    },
  });
}
