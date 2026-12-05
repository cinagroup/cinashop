import { describe, expect, it, vi } from 'vitest';
import { createWelcomeSessionEpoch } from '../src/api/welcomeSessionEpoch';

describe('welcome session epoch', () => {
  it('invalidates same-tab auth events and cross-tab auth storage changes, then disposes', () => {
    const target = new EventTarget() as Window;
    const storage = {} as Storage;
    Object.defineProperty(target, 'localStorage', { value: storage });
    const changed = vi.fn(), e = createWelcomeSessionEpoch(target, changed);
    target.dispatchEvent(new Event('admin-session-changed'));
    const other = new Event('storage');
    Object.defineProperties(other, { key: { value: 'admin_token' }, storageArea: { value: storage } });
    target.dispatchEvent(other);
    const unrelated = new Event('storage');
    Object.defineProperties(unrelated, { key: { value: 'another-key' }, storageArea: { value: storage } });
    target.dispatchEvent(unrelated);
    expect(e.current()).toBe(2);
    expect(changed).toHaveBeenCalledTimes(2);
    e.dispose();
    target.dispatchEvent(new Event('admin-session-changed'));
    expect(e.current()).toBe(2);
  });
});
