import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import type { PickupStore } from '@/types/order';
import {
  browserPickupCoordinates, deviceCoordinates, pickupAdmission, pickupStoreCoordinates, decodeNearbyPickupStores, readNearbyPickupStores,
  type PickupAdmission, type PickupCoordinates, type PickupRank,
} from '@/api/checkoutPickupDiscovery';

interface PickupScope {
  epoch: number; generation: number; uid: number; token: string; session: number; admitted: PickupAdmission[];
}
interface Dependencies {
  active: () => boolean; generation: () => number; stores: () => readonly PickupStore[];
  selected: () => number; select: (id: number) => void;
}
const sameAdmission = (a: readonly PickupAdmission[], b: readonly PickupAdmission[] | null) =>
  !!b && a.length === b.length && a.every((row, i) => row.id === b[i].id && row.latitude === b[i].latitude && row.longitude === b[i].longitude);
const mapText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/u.test(value);

/** A completely advisory presentation lane: authoritative stores, selected
 * store, contact, coupon/quote options and pending intent remain owned by
 * useCheckout. No location is retained in reactive or persistent state. */
export function useCheckoutPickupDiscovery(deps: Dependencies) {
  const auth = useAuthStore(), ranking = shallowRef<PickupRank[] | null>(null), busy = ref(false), notice = ref('');
  let epoch = 0, disposed = false, timer: ReturnType<typeof setTimeout> | undefined;
  let nearbyRead: ReturnType<typeof readNearbyPickupStores> | null = null;
  const admission = computed(() => pickupAdmission(deps.stores()));
  const available = computed(() => !disposed && deps.active() && !!auth.token && auth.uid > 0 && !!admission.value);
  const displayStores = computed(() => {
    const admitted = deps.stores(), ranks = ranking.value;
    if (!ranks || !available.value) return admitted;
    const byId = new Map(admitted.map(row => [row.id, row]));
    return ranks.map(rank => byId.get(rank.id)).filter((row): row is PickupStore => !!row);
  });
  const rankedById = computed(() => new Map((ranking.value ?? []).map(row => [row.id, row])));
  const nearest = computed(() => available.value ? ranking.value?.find(row => row.distance !== null)?.id ?? 0 : 0);
  const selectedDestination = computed(() => {
    if (!available.value) return null;
    const store = deps.stores().find(row => row.id === deps.selected());
    if (!store) return null;
    const coordinates = pickupStoreCoordinates(store);
    if (!coordinates || !mapText(store.name, 200) || !store.name.trim()
      || !mapText(store.address, 500) || !mapText(store.detailed_address, 500)) return null;
    return { ...coordinates, name: store.name, address: [store.address, store.detailed_address].filter(Boolean).join(' ') };
  });
  function clearTimer() { if (timer !== undefined) clearTimeout(timer); timer = undefined; }
  function reset() {
    epoch++; clearTimer(); nearbyRead?.cancel(); nearbyRead = null;
    ranking.value = null; busy.value = false; notice.value = '';
  }
  function scope(): PickupScope {
    return { epoch, generation: deps.generation(), uid: auth.uid, token: auth.token, session: auth.sessionVersion,
      admitted: admission.value!.map(row => ({ ...row })) };
  }
  const activeNow = () => !disposed && deps.active() && available.value;
  function current(s: PickupScope) {
    return activeNow() && epoch === s.epoch && deps.generation() === s.generation
      && auth.uid === s.uid && auth.token === s.token && auth.sessionVersion === s.session
      && sameAdmission(s.admitted, admission.value);
  }
  function manual(s: PickupScope, message = '位置不可用，仍可手动选择自提门店') {
    if (!current(s)) return;
    reset(); notice.value = message;
  }
  async function nearby(s: PickupScope, position: PickupCoordinates) {
    if (!current(s)) return;
    try {
      const read = readNearbyPickupStores(position);
      nearbyRead = read;
      // A native transport that never settles must not hold this advisory UI.
      timer = setTimeout(() => manual(s, '附近门店读取超时，仍可手动选择'), 11_000);
      const value = await read.promise;
      if (!current(s) || nearbyRead !== read) return;
      const rows = decodeNearbyPickupStores(value, s.admitted);
      if (!rows.some(row => row.distance !== null)) { manual(s, '暂无可定位的自提门店，仍可手动选择'); return; }
      ranking.value = rows; busy.value = false; notice.value = '已按距离排列门店，原选择不变；距离仅供参考。';
    } catch {
      manual(s, '附近门店读取失败或门店资料已变化，仍可手动选择或刷新配送信息');
    } finally {
      if (current(s)) { nearbyRead = null; clearTimer(); busy.value = false; }
    }
  }
  function findNearby() {
    if (!activeNow() || busy.value) return;
    reset(); const s = scope(); busy.value = true; notice.value = '正在读取本次位置…';
    let settled = false;
    const accept = (raw: unknown, browser: boolean) => {
      if (settled) return; settled = true;
      if (!current(s)) return; clearTimer();
      const position = browser ? browserPickupCoordinates(raw) : deviceCoordinates(raw);
      if (!position) { manual(s); return; }
      notice.value = '正在查找附近自提门店…'; void nearby(s, position);
    };
    const deny = () => { if (!settled) { settled = true; manual(s); } };
    timer = setTimeout(deny, 10_000);
    try {
      // #ifdef H5
      // Uni H5 getLocation falls back to a provider on denial. Browser
      // permission failure instead leaves manual selection untouched.
      if (typeof navigator === 'undefined' || !navigator.geolocation) { deny(); return; }
      navigator.geolocation.getCurrentPosition(result => accept(result?.coords, true), deny,
        { enableHighAccuracy: false, timeout: 8_000, maximumAge: 0 });
      // #endif
      // #ifndef H5
      uni.getLocation({ type: 'gcj02', isHighAccuracy: false, success: result => accept(result, false), fail: deny });
      // #endif
    } catch { deny(); }
  }
  function rangeFor(id: number): string | null { return available.value ? rankedById.value.get(id)?.range ?? null : null; }
  function selectNearest() {
    const id = nearest.value;
    if (activeNow() && id && deps.stores().some(row => row.id === id)) deps.select(id);
  }
  function openSelectedMap() {
    const destination = selectedDestination.value;
    if (!activeNow() || !destination) return;
    const owner = scope();
    try {
      // #ifdef H5
      // Uni H5 openLocation automatically asks for the buyer's origin. Open a
      // destination-only map instead; no buyer position or checkout referrer.
      if (typeof window === 'undefined') { notice.value = '当前设备无法打开地图'; return; }
      const query = new URLSearchParams({ position: destination.longitude + ',' + destination.latitude,
        name: [destination.name, destination.address].filter(Boolean).join(' · '), src: 'CinaShop', coordinate: 'gaode', callnative: '0' });
      const opened = window.open('https://uri.amap.com/marker?' + query.toString(), '_blank', 'noopener,noreferrer');
      if (opened) opened.opener = null;
      else if (current(owner)) notice.value = '如地图未打开，请检查浏览器弹窗设置';
      // #endif
      // #ifndef H5
      uni.openLocation({ ...destination, fail: () => { if (current(owner)) notice.value = '地图暂无法打开，可查看门店地址'; } });
      // #endif
    } catch { if (current(owner)) notice.value = '地图暂无法打开，可查看门店地址'; }
  }
  const stop = watch([available, admission, () => auth.uid, () => auth.token, () => auth.sessionVersion], reset, { flush: 'sync' });
  function dispose() { if (!disposed) { disposed = true; stop(); reset(); } }
  onScopeDispose(dispose);
  return { available, busy, notice, displayStores, nearest, selectedDestination, findNearby, rangeFor, selectNearest, openSelectedMap, reset, dispose };
}
