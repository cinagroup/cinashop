import { computed, onScopeDispose, ref } from 'vue';
import { apiSearchRankPreview, apiSearchSuggestions, searchRankImage, searchSuggestionWord, type SearchRankPreview, type SearchSuggestion } from '@/api/searchDiscovery';
import { PRODUCT_RANK_TABS, type ProductRankType } from '@/api/productRank';

const DEBOUNCE_MS = 280;
interface RankPanel { type: ProductRankType; label: string; rows: SearchRankPreview[]; loading: boolean; error: string; revision: number }
interface Scope { host: () => boolean; route: string; revision: number }
function routeHash() {
  // #ifdef H5
  if (typeof window !== 'undefined') return window.location?.hash ?? '';
  // #endif
  return '';
}
function searchRoute(value: string) {
  const path = value.replace(/^#/, '').split('?')[0];
  return path === '' || path === '/pages/goods/search';
}
function documentShown() {
  // #ifdef H5
  if (typeof document !== 'undefined') return document.visibilityState !== 'hidden';
  // #endif
  return true;
}

/** Public discovery is independent from committed product search and its
 * local/server history. Page and actor admission are owned by useGoodsSearch. */
export function useSearchDiscovery(deps: { active: () => boolean; capture: () => () => boolean; draft: () => string }) {
  const suggestions = ref<SearchSuggestion[]>([]), suggestionLoading = ref(false), suggestionError = ref('');
  const suggestionRevision = ref(0), panelRevision = ref(0), mediaRevision = ref(0);
  const panels = ref<RankPanel[]>(PRODUCT_RANK_TABS.map(tab => ({ ...tab, rows: [], loading: false, error: '', revision: 0 })));
  const failedImages = ref<string[]>([]);
  let revision = 0, navigationRevision = 0, navigating = false, disposed = false, route = routeHash(), docVisible = documentShown();
  let debounce: ReturnType<typeof setTimeout> | undefined, mediaTimer: ReturnType<typeof setTimeout> | undefined;
  const active = () => !disposed && deps.active() && docVisible && documentShown() && searchRoute(route) && routeHash() === route;
  const scope = (): Scope => ({ host: deps.capture(), route, revision });
  const current = (s: Scope) => active() && s.revision === revision && s.route === route && s.host();
  function clearSuggestions() {
    suggestionRevision.value++;
    if (debounce !== undefined) clearTimeout(debounce);
    debounce = undefined; suggestions.value = []; suggestionLoading.value = false; suggestionError.value = '';
  }
  function clearMediaTimer() { if (mediaTimer !== undefined) clearTimeout(mediaTimer); mediaTimer = undefined; }
  function reset() {
    revision++; navigationRevision++; navigating = false; clearSuggestions(); clearMediaTimer(); panelRevision.value++; failedImages.value = [];
    for (const panel of panels.value) { panel.revision++; panel.rows = []; panel.loading = false; panel.error = ''; }
  }
  function scheduleMedia() {
    clearMediaTimer(); mediaRevision.value++;
    if (!active()) return;
    const now = Date.now(), deadlines = panels.value.flatMap(panel => panel.rows.flatMap(row => [row.previewExpiresAt, row.navigationExpiresAt]))
      .filter((value): value is number => value !== null && value > now);
    if (!deadlines.length) return;
    const s = scope(), delay = Math.min(2_147_483_647, Math.min(...deadlines) - now + 1);
    mediaTimer = setTimeout(() => { mediaTimer = undefined; if (current(s)) scheduleMedia(); }, delay);
  }
  function updateDraft(raw: string) {
    clearSuggestions();
    if (!active()) return;
    const word = searchSuggestionWord(raw);
    if (!word) return;
    const s = scope(), generation = suggestionRevision.value;
    const admitted = () => current(s) && generation === suggestionRevision.value && deps.draft() === raw;
    debounce = setTimeout(async () => {
      debounce = undefined;
      if (!admitted()) return;
      suggestionLoading.value = true;
      try { const rows = await apiSearchSuggestions(word); if (admitted()) suggestions.value = rows; }
      catch { if (admitted()) suggestionError.value = '关键词联想暂不可用，可继续搜索'; }
      finally { if (admitted()) suggestionLoading.value = false; }
    }, DEBOUNCE_MS);
  }
  async function loadRank(type: ProductRankType) {
    if (!active()) return;
    const panel = panels.value.find(row => row.type === type);
    if (!panel) return;
    const s = scope(), generation = ++panel.revision;
    const admitted = () => current(s) && panel.revision === generation;
    panel.rows = []; panel.loading = true; panel.error = '';
    failedImages.value = failedImages.value.filter(key => !key.startsWith(panelRevision.value + ':' + type + ':'));
    scheduleMedia();
    try {
      const rows = await apiSearchRankPreview(type);
      if (admitted()) { panel.rows = rows; scheduleMedia(); }
    } catch { if (admitted()) panel.error = '榜单预览暂不可用'; }
    finally { if (admitted()) panel.loading = false; }
  }
  function admit() {
    route = routeHash(); docVisible = documentShown();
    if (active()) for (const tab of PRODUCT_RANK_TABS) void loadRank(tab.type);
  }
  function invalidateRoute() {
    const next = routeHash(), shown = documentShown();
    if (route === next && docVisible === shown) return;
    reset(); route = next; docVisible = shown;
    if (active()) admit();
  }
  function navigate(s: Scope, url: string) {
    if (!current(s) || navigating) return;
    const request = ++navigationRevision; navigating = true;
    const fail = () => { if (request === navigationRevision && current(s)) { navigating = false; uni.showToast({ title: '链接打开失败，请重试', icon: 'none' }); } };
    try { uni.navigateTo({ url, fail }); } catch { fail(); }
  }
  const suggestionEntries = computed(() => {
    const s = scope(), generation = suggestionRevision.value, draft = deps.draft();
    return suggestions.value.map(row => {
      const id = row.id, title = row.title, key = generation + ':' + id;
      return { key, row, tap: () => {
        if (!current(s) || navigating || generation !== suggestionRevision.value || deps.draft() !== draft
          || !suggestions.value.includes(row) || row.id !== id || row.title !== title) return;
        clearSuggestions();
        // A predictive tap is an explicit product-ID scoped list, never a
        // keyword query (which would widen the original result and write history).
        navigate(s, '/pages/goods/list?ids=' + encodeURIComponent(String(id)));
      } };
    });
  });
  const rankEntries = computed(() => {
    // Transient media/target capabilities age without any automatic read.
    void mediaRevision.value;
    const s = scope(), all = panelRevision.value, now = Date.now();
    const panelCurrent = () => current(s) && all === panelRevision.value;
    return panels.value.map(panel => {
      const type = panel.type, generation = panel.revision;
      const admitted = () => panelCurrent() && panel.revision === generation;
      return { type, label: panel.label, key: all + ':' + type, loading: panel.loading, error: panel.error,
        open: () => { if (admitted()) navigate(s, '/pages/columnGoods/rank/index?type=' + encodeURIComponent(String(type))); },
        retry: () => { if (admitted()) void loadRank(type); },
        cards: panel.rows.map((row, index) => {
          const source = JSON.stringify(row), id = row.id, key = all + ':' + type + ':' + generation + ':' + id;
          const rowCurrent = () => admitted() && panel.rows.includes(row) && JSON.stringify(row) === source;
          const expired = row.navigationExpiresAt !== null && now >= row.navigationExpiresAt;
          return { key, row, position: index + 1, image: failedImages.value.includes(key) ? '' : searchRankImage(row, now),
            hint: expired ? '活动已过期，请刷新榜单' : row.navigationHint,
            tap: () => {
              if (!rowCurrent() || navigating) return;
              if (row.navigationExpiresAt !== null && Date.now() >= row.navigationExpiresAt) {
                uni.showToast({ title: '活动已过期，请刷新榜单', icon: 'none' }); return;
              }
              if (!row.destination) { uni.showToast({ title: row.navigationHint, icon: 'none' }); return; }
              navigate(s, row.destination);
            },
            imageError: () => { if (rowCurrent() && !failedImages.value.includes(key)) failedImages.value = [...failedImages.value, key]; },
          };
        }) };
    });
  });
  // #ifdef H5
  if (typeof window !== 'undefined') window.addEventListener('hashchange', invalidateRoute);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', invalidateRoute);
  // #endif
  function dispose() {
    if (disposed) return; disposed = true; reset();
    // #ifdef H5
    if (typeof window !== 'undefined') window.removeEventListener('hashchange', invalidateRoute);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', invalidateRoute);
    // #endif
  }
  onScopeDispose(dispose);
  return { suggestions, suggestionLoading, suggestionError, suggestionEntries, rankEntries, updateDraft, clearSuggestions, admit, reset, dispose };
}
