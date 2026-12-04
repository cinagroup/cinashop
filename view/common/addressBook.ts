/** Buyer-address management only; checkout continues to own its existing selection contract. */
export interface AddressRow {
  id: number; uid: number; real_name: string; phone: string; province: string; city: string;
  district: string; street: string; city_id: number; detail: string; is_default: 0 | 1;
  post_code: number; latitude: string; longitude: string;
}
export interface AddressRegion { id: number; label: string; pid: number; level: number; expandable: boolean }
export interface AddressForm { id?: number; real_name: string; phone: string; detail: string; isDefault: boolean }
export interface AddressWrite {
  id?: number; real_name: string; phone: string; detail: string; province: string; city: string;
  district: string; street: string; city_id: number; is_default: 0 | 1;
  post_code: number; latitude: string; longitude: string;
}
interface Session { uid: number; key: string; current: () => boolean }
interface AddressDependencies {
  capture: () => Session;
  list: () => Promise<unknown>; detail: (id: number) => Promise<unknown>;
  regions: (parent: number) => Promise<unknown>; save: (body: AddressWrite) => Promise<unknown>;
  remove: (id: number) => Promise<unknown>; setDefault: (id: number) => Promise<unknown>;
  confirm: () => Promise<boolean>;
}

/** The barrier contains no addresses, recipients, or tokens. Keep it across page
 * unmounts within one authenticated session when the result of a write is unknown. */
export function addressWriteBarrier() { return { owner: '', phase: 'idle' as 'idle' | 'pending' | 'uncertain', serial: 0 }; }
type Barrier = ReturnType<typeof addressWriteBarrier>;

export function initialAddressBook() {
  return {
    addresses: [] as AddressRow[], loading: false, loaded: false, error: '', message: '',
    blocked: false, pending: false, inspected: false, confirming: false,
    form: null as AddressForm | null, original: null as AddressRow | null, formLoading: false, formError: '',
    options: [] as AddressRegion[][], selected: [] as AddressRegion[], regionLoading: false, regionError: '',
  };
}
export type AddressBookState = ReturnType<typeof initialAddressBook>;
const invalid = () => Error('地址数据异常，请刷新核对');
const integer = (value: unknown, minimum = 1): value is number => typeof value === 'number' && Number.isSafeInteger(value)
  && value >= minimum && value <= 2147483647;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
function string(value: unknown, maximum: number) {
  if (typeof value !== 'string' || value.length > maximum) throw invalid();
  return value;
}
function parseAddress(value: unknown, uid: number): AddressRow {
  const a = object(value);
  if (!integer(a.id) || a.uid !== uid || !integer(a.city_id, 0) || ![0, 1].includes(Number(a.is_default))
    || typeof a.is_default !== 'number' || (a.is_del !== undefined && a.is_del !== 0)) throw invalid();
  const postCode = a.post_code ?? 0;
  if (!integer(postCode, 0)) throw invalid();
  return {
    id: a.id, uid, real_name: string(a.real_name, 25), phone: string(a.phone, 16),
    province: string(a.province, 64), city: string(a.city, 64), district: string(a.district, 64),
    street: string(a.street ?? '', 100), city_id: a.city_id, detail: string(a.detail, 256), is_default: a.is_default as 0 | 1,
    post_code: postCode, latitude: string(a.latitude ?? '', 16), longitude: string(a.longitude ?? '', 16),
  };
}
function parseList(value: unknown, uid: number) {
  if (!Array.isArray(value)) throw invalid();
  const addresses = value.map(row => parseAddress(row, uid)), ids = new Set(addresses.map(a => a.id));
  if (ids.size !== addresses.length) throw invalid();
  return addresses;
}
function parseRegions(value: unknown, pid: number, level: number): AddressRegion[] {
  if (!Array.isArray(value) || value.length > 5000) throw invalid();
  const seen = new Set();
  return value.map(raw => {
    const r = object(raw);
    if (!integer(r.id) || r.value !== r.id || r.pid !== pid || r.level !== level || seen.has(r.id)
      || (r.children !== undefined && (!Array.isArray(r.children) || r.children.length))) throw invalid();
    const label = string(r.label, level === 4 ? 100 : 64);
    if (!label.trim() || label !== label.trim()) throw invalid();
    seen.add(r.id);
    return { id: r.id, pid, level, label, expandable: r.children !== undefined };
  });
}
const unknownMessage = '操作结果待核对。请刷新并查看地址列表，确认实际结果后再继续；不会自动重复提交。';
function addressForm(a?: AddressRow): AddressForm {
  return { ...(a ? { id: a.id } : {}), real_name: a?.real_name ?? '', phone: a?.phone ?? '', detail: a?.detail ?? '', isDefault: a?.is_default === 1 };
}
export const addressRegionText = (a: Pick<AddressRow, 'province' | 'city' | 'district' | 'street'>) =>
  [a.province, a.city, a.district, a.street].filter(Boolean).join(' ');

export function createAddressBook(state: AddressBookState, d: AddressDependencies, barrier: Barrier) {
  let page = 0, formEpoch = 0, regionEpoch = 0;
  function syncBarrier(session = d.capture()) {
    if (barrier.owner !== session.key) {
      state.blocked = false; state.pending = false; state.inspected = false; return;
    }
    state.blocked = barrier.phase !== 'idle'; state.pending = barrier.phase === 'pending';
    if (!state.blocked || state.pending) state.inspected = false;
  }
  function clearForm() {
    formEpoch++; regionEpoch++; state.form = null; state.original = null; state.formLoading = false; state.formError = '';
    state.options = []; state.selected = []; state.regionLoading = false; state.regionError = '';
  }
  function clear() {
    page++; clearForm();
    state.addresses = []; state.loading = false; state.loaded = false; state.error = ''; state.message = ''; state.inspected = false; state.confirming = false;
    syncBarrier();
  }
  async function load(preserveMessage = false) {
    const message = preserveMessage ? state.message : '';
    clear();
    const session = d.capture(), generation = page;
    if (!session.current() || !integer(session.uid)) return;
    const current = () => page === generation && session.current();
    state.message = state.blocked ? unknownMessage : message;
    state.loading = true;
    try {
      const result = parseList(await d.list(), session.uid);
      if (!current()) return;
      state.addresses = result; state.loaded = true; syncBarrier(session);
      if (state.blocked) { state.message = unknownMessage; state.inspected = !state.pending; }
    } catch {
      if (current()) state.error = '地址加载失败，请重新读取';
    } finally {
      if (current()) state.loading = false;
    }
  }
  function acknowledge() {
    const session = d.capture(); syncBarrier(session);
    if (!session.current() || !state.loaded || !state.inspected || state.pending || !state.blocked || barrier.owner !== session.key) return;
    barrier.phase = 'idle'; syncBarrier(session); state.message = '';
  }
  function currentRow(id: number) { return state.addresses.find(a => a.id === id); }
  function canManage() {
    const session = d.capture();
    syncBarrier(session);
    return session.current() && integer(session.uid) && state.loaded && !state.loading && !state.blocked && !state.confirming;
  }
  function regionComplete() {
    const chain = state.selected;
    return (chain.length === 3 || chain.length === 4) && !chain[chain.length - 1].expandable
      && !state.regionLoading && !state.regionError;
  }
  async function regionOptions(session: Session, generation: number, currentForm: number, parent: number, depth: number, saved?: AddressRow) {
    const request = ++regionEpoch;
    const current = () => session.current() && page === generation && formEpoch === currentForm
      && regionEpoch === request && !!state.form;
    state.regionLoading = true; state.regionError = '';
    try {
      const nodes = parseRegions(await d.regions(parent), parent, depth + 1);
      if (!current()) return;
      if (nodes.some(node => state.selected.slice(0, depth).some(ancestor => ancestor.id === node.id))) throw invalid();
      state.options = [...state.options.slice(0, depth), nodes];
      if (!nodes.length) throw invalid();
      if (saved) {
        const label = [saved.province, saved.city, saved.district, saved.street][depth];
        const matches = nodes.filter(node => node.label === label);
        const node = matches.length === 1 ? matches[0] : undefined;
        if (!node || (depth === 3 && node.expandable) || (depth < 2 && !node.expandable)) {
          state.regionError = '原地址区域需重新选择'; return;
        }
        state.selected = [...state.selected.slice(0, depth), node];
        if (node.expandable) {
          // A historical district-only address may now require a street. Let
          // the user select the missing fourth level without inventing a leaf.
          await regionOptions(session, generation, currentForm, node.id, depth + 1,
            depth === 2 && !saved.street ? undefined : saved);
        } else if ((depth === 2 && saved.street) || (saved.city_id && saved.city_id !== node.id)) {
          state.regionError = '原地址区域需重新选择';
        }
      }
    } catch {
      if (current()) state.regionError = '区域加载失败，请重新选择';
    } finally {
      if (current()) state.regionLoading = false;
    }
  }
  async function openEdit(id?: number) {
    if (!canManage()) return;
    const selected = id === undefined ? undefined : currentRow(id);
    if (id !== undefined && !selected) return;
    clearForm();
    state.form = addressForm(selected);
    const session = d.capture(), generation = page, currentForm = formEpoch;
    const current = () => session.current() && page === generation && formEpoch === currentForm && !!state.form;
    let saved: AddressRow | undefined;
    if (selected) {
      state.formLoading = true;
      try {
        saved = parseAddress(await d.detail(selected.id), session.uid);
        if (!current()) return;
        if (saved.id !== selected.id) throw invalid();
        state.original = saved; state.form = addressForm(saved);
      } catch {
        if (current()) state.formError = '地址详情加载失败，请关闭并重试';
        return;
      } finally { if (current()) state.formLoading = false; }
    }
    if (current()) await regionOptions(session, generation, currentForm, 0, 0, saved);
  }
  function closeForm() { syncBarrier(); if (!state.pending) clearForm(); }
  async function restartRegions() {
    if (!canManage() || !state.form || state.formLoading || (state.form.id && !state.original)) return;
    state.selected = []; state.options = []; state.formError = '';
    await regionOptions(d.capture(), page, formEpoch, 0, 0);
  }
  async function pick(depth: number, id: number) {
    if (!canManage() || !state.form || state.formLoading || (state.form.id && !state.original) || depth < 0 || depth > 3) return;
    const node = state.options[depth]?.find(n => n.id === id);
    if (!node || (depth > 0 && node.pid !== state.selected[depth - 1]?.id)) return;
    regionEpoch++;
    state.selected = [...state.selected.slice(0, depth), node];
    state.options = state.options.slice(0, depth + 1); state.regionLoading = false; state.regionError = ''; state.formError = '';
    if (node.expandable && depth < 3) await regionOptions(d.capture(), page, formEpoch, node.id, depth + 1);
    else if (depth < 2 || node.expandable) state.regionError = '该区域不支持完整配送地址，请重新选择';
  }
  function makeWrite(): AddressWrite {
    const form = state.form!, original = state.original;
    const name = form.real_name.trim(), phone = form.phone.trim(), detail = form.detail.trim();
    if (!name || name.length > 25) throw Error('请填写收货人姓名（最多25字）');
    if (!/^(?:1[3-9]\d{9}|(?:\d{3,4}-)?\d{7,8})$/.test(phone)) throw Error('请填写正确的联系电话');
    if (!detail || detail.length > 256) throw Error('请填写详细地址（最多256字）');
    if (!regionComplete()) throw Error('请选择完整省市区及配送街道');
    if (form.id !== undefined && (original?.id !== form.id || !currentRow(form.id))) throw invalid();
    const [province, city, district, street] = state.selected.map(n => n.label);
    const sameRegion = original?.province === province && original.city === city && original.district === district && original.street === (street ?? '');
    const sameLocation = sameRegion && original?.detail === detail;
    return { ...(form.id !== undefined ? { id: form.id } : {}), real_name: name, phone, detail, province, city, district,
      street: street ?? '', city_id: state.selected[state.selected.length - 1].id, is_default: form.isDefault ? 1 : 0,
      post_code: sameRegion ? original.post_code : 0, latitude: sameLocation ? original!.latitude : '', longitude: sameLocation ? original!.longitude : '' };
  }
  async function write(action: () => Promise<unknown>, accepted: (result: unknown) => boolean, message: string) {
    if (!canManage()) return;
    const session = d.capture(), generation = page;
    barrier.owner = session.key; barrier.phase = 'pending'; const serial = ++barrier.serial; syncBarrier(session);
    const current = () => session.current() && page === generation;
    let success = false;
    try { success = accepted(await action()); } catch { /* The write may have reached the server. */ }
    if (barrier.owner !== session.key || barrier.serial !== serial) return;
    barrier.phase = success && current() ? 'idle' : 'uncertain';
    if (!current()) return;
    syncBarrier(session); clearForm();
    state.message = success ? message : unknownMessage;
    await load(true);
  }
  async function save() {
    if (!canManage() || !state.form || state.formLoading) return;
    try {
      const body = makeWrite();
      await write(() => d.save(body), result => {
        const receipt = object(result);
        return integer(receipt.id) && (body.id !== undefined ? body.id === receipt.id : !currentRow(receipt.id));
      }, '地址已保存');
    } catch (e) { state.formError = e instanceof Error ? e.message : '地址填写有误'; }
  }
  async function setDefault(id: number) {
    if (!canManage() || state.form || currentRow(id)?.is_default !== 0) return;
    await write(() => d.setDefault(id), result => result === null, '已设为默认地址');
  }
  async function remove(id: number) {
    if (!canManage() || state.form || !currentRow(id)) return;
    const session = d.capture(), generation = page, row = currentRow(id);
    state.confirming = true;
    let yes = false;
    try { yes = await d.confirm(); } catch { /* cancel */ }
    if (!session.current() || page !== generation) return;
    state.confirming = false;
    if (!yes || row !== currentRow(id) || state.form) return;
    await write(() => d.remove(id), result => result === null, '地址已删除');
  }
  return { clear, load, acknowledge, openEdit, closeForm, restartRegions, pick, regionComplete, save, setDefault, remove };
}
