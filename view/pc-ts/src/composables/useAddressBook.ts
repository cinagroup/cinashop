import { onBeforeUnmount, reactive, watch, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessageBox } from 'element-plus';
import { captureAuthSession, getUid, isCurrentAuthSession, onAuthChange } from '@/utils/auth';
import { apiAddressBookList, apiAddressBookDetail, apiAddressBookRegions, apiAddressBookSave, apiAddressBookDefault, apiAddressBookRemove } from '@/api/addressBook';
import { addressWriteBarrier, createAddressBook, initialAddressBook } from '../../../common/addressBook';

const barrier = addressWriteBarrier();
export function useAddressBook() {
  const route = useRoute(), router = useRouter(), path = '/user/address', state = reactive(initialAddressBook()), loggedIn = ref(false);
  let disposed = false, visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
  const flow = createAddressBook(state, {
    capture: () => {
      const session = captureAuthSession(), uid = getUid(), fullPath = route.fullPath;
      return { uid, key: uid + ':' + session.generation, current: () => Boolean(session.token) && visible && !disposed
        && route.path === path && fullPath === route.fullPath && uid === getUid() && isCurrentAuthSession(session) };
    },
    list: apiAddressBookList, detail: apiAddressBookDetail, regions: apiAddressBookRegions, save: apiAddressBookSave,
    remove: apiAddressBookRemove, setDefault: apiAddressBookDefault,
    confirm: () => ElMessageBox.confirm('确定删除该收货地址吗？', '提示', { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' }).then(() => true).catch(() => false),
  }, barrier);
  function refresh() {
    loggedIn.value = Boolean(captureAuthSession().token && getUid());
    flow.clear();
    if (loggedIn.value && route.path === path && visible && !disposed) void flow.load();
  }
  watch(() => route.fullPath, refresh, { immediate: true, flush: 'sync' });
  const stopAuth = onAuthChange(() => {
    loggedIn.value = Boolean(captureAuthSession().token && getUid()); flow.clear();
  });
  function visibilityChanged() { visible = document.visibilityState !== 'hidden'; refresh(); }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibilityChanged);
  onBeforeUnmount(() => {
    disposed = true; visible = false; stopAuth(); flow.clear();
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibilityChanged);
  });
  return { state, loggedIn, ...flow, login: () => router.push('/login') };
}
