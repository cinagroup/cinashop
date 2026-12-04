import { categoryId, categoryQuery, type CategoryScope } from './categoryCatalog';

export type CatalogueGroup = 'brands' | 'labels';
export type CatalogueSort = '' | 'sales' | 'price_asc' | 'price_desc';
type Group = CatalogueGroup;
interface Selection { brands: number[]; labels: number[] }
interface Choice { id: number; name: string }
interface Choices { brands: Choice[]; labels: Choice[] }
interface Base extends CategoryScope { ids?: string; keyword?: string }
interface Query extends Base { brand_id?: string; store_label_id?: string; page: number; limit: number; priceOrder?: 'asc' | 'desc'; salesOrder?: 'desc' }
const emptySelection = (): Selection => ({ brands: [], labels: [] });
const emptyChoices = (): Choices => ({ brands: [], labels: [] });
export const catalogueRouteKeys = ['cid','sid','tid','keyword','searchValue','ids','productId','brand_id','brandId','store_label_id'];

function readIds(raw: unknown): number[] {
  if (typeof raw !== 'number' && typeof raw !== 'string') throw Error('商品筛选标识无效');
  const parts = String(raw).split(',');
  if (parts.length > 100) throw Error('商品筛选标识超过上限');
  return [...new Set(parts.map(categoryId))].sort((a, b) => a - b);
}
function aliasedIds(raw: Record<string, unknown>, name: string, alias?: string): number[] {
  const first = raw[name] === undefined ? undefined : readIds(raw[name]);
  const other = !alias || raw[alias] === undefined ? undefined : readIds(raw[alias]);
  if (first && other && first.join() !== other.join()) throw Error('商品筛选范围冲突');
  return first ?? other ?? [];
}
export function catalogueRoute(raw: Record<string, unknown>) {
  const base: Base = categoryQuery(raw);
  const ids = aliasedIds(raw, 'ids', 'productId');
  if (ids.length) base.ids = ids.join(',');
  const word = raw.keyword ?? raw.searchValue ?? '';
  if (raw.keyword !== undefined && raw.searchValue !== undefined && raw.keyword !== raw.searchValue) throw Error('搜索文字参数冲突');
  if (typeof word !== 'string' || [...word].length > 100 || /[\u0000-\u001f\u007f]/u.test(word)) throw Error('搜索文字无效');
  if (word.trim()) base.keyword = word.trim();
  return { base, selection: { brands: aliasedIds(raw, 'brand_id', 'brandId'), labels: aliasedIds(raw, 'store_label_id') } };
}

export function catalogueChoices(raw: unknown): Choices {
  const data = raw as Record<string, unknown> | null;
  function choices(rows: unknown, nameKey: string): Choice[] {
    if (!Array.isArray(rows) || rows.length > 10000) throw Error('商品筛选选项无效');
    const seen = new Set<number>();
    return rows.map(row => {
      const id = categoryId(row?.id), name = row?.[nameKey];
      if (seen.has(id) || typeof name !== 'string' || !name.trim() || [...name].length > 255 || /[\u0000-\u001f\u007f]/u.test(name)) throw Error('商品筛选选项无效');
      seen.add(id);
      return { id, name };
    });
  }
  return { brands: choices(data?.brand, 'brand_name'), labels: choices(data?.store_label, 'label_name') };
}
export function catalogueState<Row>() {
  return {
    base: {} as Base, selected: emptySelection(), draft: emptySelection(), choices: emptyChoices(),
    open: false, facetLoading: false, facetError: '', sort: '' as CatalogueSort, list: [] as Row[], page: 1,
    total: 0, loading: false, error: '', routeError: '', hasMore: false, retryPage: 1, retryAppend: false, refreshRequired: false,
  };
}
export function ordinaryCatalogue<Row extends { id: number }>(
  state: ReturnType<typeof catalogueState<Row>>,
  options: { limit: number; currentActor: () => () => boolean; products: (query: Query) => Promise<{list: Row[]; count: number}>;
    facets: (query: Base) => Promise<Choices> },
) {
  let listRevision = 0, facetRevision = 0, active = false;
  function close() {
    facetRevision++;
    state.open = false;
    state.facetLoading = false;
    state.facetError = '';
    state.choices = emptyChoices();
    state.draft = emptySelection();
  }
  function invalidate() {
    close();
    listRevision++;
    state.list = []; state.total = 0; state.page = 1; state.hasMore = false; state.loading = false; state.error = state.routeError;
    state.retryPage = 1; state.retryAppend = false; state.refreshRequired = false;
  }
  function route(raw: Record<string, unknown>) {
    state.routeError = '';
    invalidate();
    state.sort = '';
    try { const parsed = catalogueRoute(raw); state.base = parsed.base; state.selected = parsed.selection; }
    catch (e) {
      state.base = {}; state.selected = emptySelection();
      state.routeError = state.error = e instanceof Error ? e.message : '商品链接无效';
    }
  }
  async function load(page = 1, append = false) {
    if (!active || state.routeError || !Number.isSafeInteger(page) || page < 1 || (append && (!state.hasMore || state.loading || state.refreshRequired))) return;
    const actor = options.currentActor(); if (!actor()) return;
    const revision = ++listRevision;
    const current = () => active && revision === listRevision && actor();
    const query: Query = { ...state.base, page, limit: options.limit };
    if (state.selected.brands.length) query.brand_id = state.selected.brands.join(',');
    if (state.selected.labels.length) query.store_label_id = state.selected.labels.join(',');
    if (state.sort === 'sales') query.salesOrder = 'desc';
    if (state.sort === 'price_asc' || state.sort === 'price_desc') query.priceOrder = state.sort === 'price_asc' ? 'asc' : 'desc';
    state.error = ''; state.loading = true; state.retryPage = page; state.retryAppend = append;
    if (!append) { state.refreshRequired = false; state.list = []; if (page === 1) state.total = 0; state.hasMore = false; state.page = page; }
    try {
      const { list, count } = await options.products(query);
      if (!current()) return;
      const allowed = query.ids ? new Set(query.ids.split(',').map(Number)) : null;
      if (!Array.isArray(list) || !Number.isSafeInteger(count) || count < list.length || list.length > options.limit
        || list.some(row => !row || !Number.isSafeInteger(row.id) || row.id <= 0 || (allowed && !allowed.has(row.id)))) throw Error('商品列表响应无效');
      const seen = new Set(list.map(row => row.id));
      if (seen.size !== list.length || list.length !== Math.max(0, Math.min(options.limit, count - (page - 1) * options.limit))) throw Error('商品分页响应不完整，请重新读取');
      if (append && (count !== state.total || list.some(row => state.list.some(old => old.id === row.id)))) {
        state.refreshRequired = true; throw Error('商品目录已变化，请刷新完整目录');
      }
      state.list = append ? [...state.list, ...list] : list; state.page = page;
      state.total = count; state.hasMore = list.length === options.limit && page * options.limit < count;
    } catch (e) {
      if (current()) state.error = e instanceof Error ? e.message : '商品列表读取失败';
    } finally { if (current()) state.loading = false; }
  }
  async function readFacets() {
    if (!active || !state.open || state.routeError) return;
    const actor = options.currentActor(); if (!actor()) return;
    const revision = ++facetRevision;
    const current = () => active && revision === facetRevision && actor();
    state.facetLoading = true; state.facetError = ''; state.choices = emptyChoices();
    try { const choices = await options.facets({ ...state.base }); if (current()) state.choices = choices; }
    catch (e) { if (current()) state.facetError = e instanceof Error ? e.message : '商品筛选读取失败'; }
    finally { if (current()) state.facetLoading = false; }
  }
  function open() {
    if (!active || state.routeError) return;
    state.open = true;
    state.draft = { brands: [...state.selected.brands], labels: [...state.selected.labels] };
    return readFacets();
  }
  function toggle(group: Group, id: number) {
    if (!state.open || !state.choices[group].some(choice => choice.id === id)) return;
    const selected = state.draft[group];
    if (selected.includes(id)) state.draft[group] = selected.filter(value => value !== id);
    else if (selected.length < 100) state.draft[group] = [...selected, id].sort((a,b) => a - b);
  }
  function apply() {
    if (!active || !state.open || state.facetLoading || state.facetError) return;
    state.selected = state.draft;
    close();
    return load();
  }
  function changeCategory(id?: number) {
    if (!active || state.routeError) return;
    if (id !== undefined) categoryId(id);
    const { cid, sid, tid, ...other } = state.base;
    state.base = id ? { ...other, cid: id } : other;
    close();
    return load();
  }
  return {
    route, load, open, close, toggle, apply, readFacets, changeCategory, invalidate,
    retry() { return state.refreshRequired ? load() : load(state.retryPage, state.retryAppend); },
    resetDraft() { state.draft = emptySelection(); },
    activate() { active = true; },
    deactivate() { active = false; invalidate(); },
  };
}
