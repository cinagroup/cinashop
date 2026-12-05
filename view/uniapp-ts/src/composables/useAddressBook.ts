import { reactive, watch, computed } from 'vue';
import { onShow, onHide, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';
import { apiAddressBookList, apiAddressBookDetail, apiAddressBookRegions, apiAddressBookSave, apiAddressBookDefault, apiAddressBookRemove } from '@/api/addressBook';
import { addressWriteBarrier, createAddressBook, initialAddressBook } from '../../../common/addressBook';

const barrier = addressWriteBarrier();
export function useAddressBook() {
  const auth = useAuthStore(), state = reactive(initialAddressBook()), path = '/pages/user/address';
  let shown = false, disposed = false, visible = true;
  function hash() {
    // #ifdef H5
    if (typeof window !== 'undefined') return window.location.hash;
    // #endif
    return '';
  }
  function matches(location: string) { return !location || location.replace(/^#/, '').split('?')[0] === path; }
  const flow = createAddressBook(state, {
    capture: () => {
      const uid = auth.uid, token = auth.token, epoch = auth.sessionVersion, location = hash();
      return { uid, key: uid + ':' + epoch, current: () => Boolean(token) && shown && visible && !disposed
        && auth.uid === uid && auth.token === token && auth.sessionVersion === epoch && matches(location) && location === hash() };
    },
    list: apiAddressBookList, detail: apiAddressBookDetail, regions: apiAddressBookRegions, save: apiAddressBookSave,
    setDefault: apiAddressBookDefault, remove: apiAddressBookRemove,
    confirm: () => new Promise<boolean>(resolve => uni.showModal({ title: '提示', content: '确定删除该收货地址吗？',
      success: result => resolve(result.confirm), fail: () => resolve(false) })),
  }, barrier);
  const loggedIn = computed(() => Boolean(auth.token && auth.uid));
  function refresh() { flow.clear(); if (shown && visible && !disposed && matches(hash()) && loggedIn.value) void flow.load(); }
  const stopAuth = watch(() => [auth.uid, auth.token, auth.sessionVersion], () => flow.clear(), { flush: 'sync' });
  onShow(() => { if (!disposed) { shown = true; refresh(); } });
  onHide(() => { shown = false; flow.clear(); });
  function visibilityChanged() {
    // #ifdef H5
    if (typeof document !== 'undefined') { visible = document.visibilityState !== 'hidden'; refresh(); }
    // #endif
  }
  // #ifdef H5
  if (typeof window !== 'undefined') window.addEventListener('hashchange', refresh);
  if (typeof document !== 'undefined') { visible = document.visibilityState !== 'hidden'; document.addEventListener('visibilitychange', visibilityChanged); }
  // #endif
  onUnload(() => {
    disposed = true; shown = false; flow.clear(); stopAuth();
    // #ifdef H5
    if (typeof window !== 'undefined') window.removeEventListener('hashchange', refresh);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibilityChanged);
    // #endif
  });
  return { state, loggedIn, ...flow, login: () => uni.navigateTo({ url: '/pages/auth/login' }) };
}
