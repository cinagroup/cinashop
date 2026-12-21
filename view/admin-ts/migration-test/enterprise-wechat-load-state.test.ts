import { createRenderer, defineComponent, h, nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({ summary: vi.fn(), catalog: vi.fn(), momentDetail: vi.fn(), categories: vi.fn(), actions: vi.fn(), welcome: vi.fn(), clear: null as null | (() => void) }));
vi.mock('@/api/enterpriseWechat', () => ({ isEnterpriseWechatPreview: () => false, apiEnterpriseWechatSummary: f.summary, apiEnterpriseWechatCatalog: f.catalog, apiEnterpriseWechatMomentDetail: f.momentDetail, apiEnterpriseWechatChannelCategories: f.categories }));
vi.mock('@/api/contactActionRead', () => ({ createContactActionReader: () => ({ list: f.actions, invalidate() {}, context() {} }) }));
vi.mock('@/api/welcomeScopedList', () => ({ readScopedWelcomeList: f.welcome }));
vi.mock('@/api/welcomeRouterBridge', () => ({ getWelcomeRouterGate: () => ({ getState: () => ({ eligible: true, navigating: false, version: 1 }), subscribe: () => () => {} }), noteWelcomePageLeave() {} }));
vi.mock('@/api/welcomeSessionEpoch', () => ({ createWelcomeSessionEpoch: (_target: unknown, clear: () => void) => { f.clear = clear; return { current: () => 1, dispose() {} }; } }));
vi.mock('@/api/welcomeCrudTransport', () => ({ createWelcomeCrudTransport: () => ({ invalidateSession() {} }) }));
vi.mock('@/api/contactActionDecision', () => ({ createContactActionDecisionClient: () => ({ invalidate() {} }), createContactActionTransport: () => ({}) }));
vi.mock('@/utils/contactActionPendingStore', () => ({ createContactActionPendingStore: () => ({}) }));
vi.mock('@/utils/auth', () => ({ getToken: () => 'test-token', getAdminSession: () => null }));
vi.mock('vue-router', () => ({ onBeforeRouteLeave() {} }));
vi.mock('element-plus', () => ({ ElMessage: { error() {} } }));
vi.mock('../src/pages/operations/WelcomeCrudPanel.vue', () => ({ default: defineComponent({ render: () => null }) }));
vi.mock('../src/pages/operations/ContactActionRecoveryPanel.vue', () => ({ default: defineComponent({ render: () => null }) }));
import Page from '../src/pages/operations/EnterpriseWechat.vue';

type N = { type: string; tagName: string; text: string; value: string; props: Record<string, unknown>; children: N[]; parent: N | null; style: { display: string }; listeners: Record<string, (event: unknown) => void>; addEventListener: (name: string, fn: (event: unknown) => void) => void; removeEventListener: (name: string) => void };
const node = (type: string, text = ''): N => {
 const listeners: N['listeners'] = {};
 return { type, tagName: type.toUpperCase(), text, value: '', props: {}, children: [], parent: null, style: { display: '' }, listeners,
  addEventListener: (name, fn) => { listeners[name] = fn; }, removeEventListener: name => { delete listeners[name]; } };
};
const renderer = createRenderer<N, N>({
 createElement: type => node(type), createText: text => node('#text', text), createComment: text => node('#comment', text),
 setText: (n, text) => { n.text = text; }, setElementText: (n, text) => { n.text = text; n.children = []; },
 patchProp: (n, key, _old, value) => { n.props[key] = value; },
 insert: (child, parent, anchor) => { if (child.parent) child.parent.children = child.parent.children.filter(x => x !== child); child.parent = parent; const i = anchor ? parent.children.indexOf(anchor) : -1; if (i < 0) parent.children.push(child); else parent.children.splice(i, 0, child); },
 remove: child => { if (child.parent) child.parent.children = child.parent.children.filter(x => x !== child); child.parent = null; },
 parentNode: n => n.parent, nextSibling: n => { const a = n.parent?.children ?? []; return a[a.indexOf(n) + 1] ?? null; },
});
const text = (n: N): string => n.text + n.children.map(text).join('');
const findClass = (n: N, name: string): N | undefined => String(n.props.class ?? '').split(' ').includes(name) ? n : n.children.map(child => findClass(child, name)).find(Boolean);
const findAttr = (n: N, key: string, value: unknown): N | undefined => n.props[key] === value
 ? n : n.children.map(child => findAttr(child, key, value)).find(Boolean);
const flush = async () => { for (let i = 0; i < 8; i++) { await Promise.resolve(); await nextTick(); } };
const summary = { members: 0, active_members: 0, clients: 0, groups: 0, channels: 0, templates: 0, moments: 0, pending_delivery_results: 0 };
const emptyActions = { actorId: 1, corpId: 'corp', scopeKey: 'a'.repeat(64), list: [], count: 0 };
const emptyWelcome = { scopeKey: 'a'.repeat(64), list: [], count: 0, limit: 15 };
let app: ReturnType<typeof renderer.createApp> | undefined;
afterEach(() => { app?.unmount(); app = undefined; vi.unstubAllGlobals(); vi.clearAllMocks(); });
function mount() {
 vi.stubGlobal('window', { indexedDB: {}, crypto: { subtle: {} }, location: { search: '' } });
 vi.stubGlobal('navigator', { locks: {} });
 const root = node('root'); app = renderer.createApp(Page);
 const stub = defineComponent({ setup: (_p, { slots, attrs }) => () => h('div', attrs, slots.default?.()) });
 for (const name of ['el-alert', 'el-tag', 'el-card', 'el-tabs', 'el-tab-pane', 'el-input', 'el-select', 'el-option', 'el-date-picker', 'el-button', 'el-table-column', 'el-pagination', 'el-dialog']) app.component(name, stub);
 app.component('el-table', defineComponent({ props: ['data', 'emptyText'], setup: props => () => h('div', Array.isArray(props.data) && props.data.length === 0 ? String(props.emptyText) : '') }));
 app.component('el-empty', defineComponent({ props: ['description'], setup: props => () => h('div', String(props.description)) }));
 app.directive('loading', {});
 const vm = app.mount(root) as unknown as { $: { setupState: Record<string, unknown> } };
 return { root, state: vm.$.setupState };
}

describe('actual EnterpriseWechat list presentation', () => {
 it('renders imported Moment delivery counts including zero on the mobile card', async () => {
  f.summary.mockResolvedValue(summary);
  f.actions.mockResolvedValue(emptyActions);
  f.catalog.mockResolvedValue({ list: [], count: 0 });
  const { root, state } = mount();
  await flush();
  f.catalog.mockResolvedValueOnce({ list: [{ id: 5, name: '新品', assigned_member_count: 4,
   user_count: 0, unuser_count: 3 }], count: 1 });
  state.activeSection = 'moment';
  (state.changeSection as () => void)();
  await flush();
  const card = findClass(root, 'mobile-card');
  expect(card).toBeDefined();
  expect(text(card!)).toContain('已发送成员0未发送成员3');
 });

 it('opens actual mobile Moment detail, distinguishes status buckets and retries safely', async () => {
  f.summary.mockResolvedValue(summary); f.actions.mockResolvedValue(emptyActions);
  f.catalog.mockResolvedValue({ list: [], count: 0 });
  const { root, state } = mount(); await flush();
  f.catalog.mockResolvedValueOnce({ list: [{ id: 5, name: '新品', user_count: 4, unuser_count: 1 }], count: 1 });
  state.activeSection = 'moment'; (state.changeSection as () => void)(); await flush();
  const card = findClass(root, 'mobile-card')!;
  const button = findAttr(card, 'text', '') ?? card.children.find(child => text(child) === '查看详情');
  expect(button).toBeDefined();
  const detail = { id: 5, name: '新品详情', create_time: 100, update_time: 120,
   info: { userCount: 5, sendUserCount: 2, unSendUserCount: 1, externalUserCount: 6 },
   catalog_authority: 'postgresql_imported_history', remote_write_authority: 'not_migrated_requires_idempotent_outbox', pii_display: 'masked' };
  f.momentDetail.mockRejectedValueOnce(Error('unavailable'));
  (button!.props.onClick as () => void)(); await flush();
  expect(f.momentDetail).toHaveBeenLastCalledWith(5);
  expect(text(root)).toContain('朋友圈详情不可用');
  f.momentDetail.mockResolvedValueOnce(detail);
  (state.retryMomentDetail as () => void)(); await flush();
  expect(text(root)).toContain('成员结果总数5已发送（状态 1）2未发送（状态 0）1其他状态2已发送客户记录数（含重复）6');
  expect(text(root)).toContain('不会刷新企业微信或触发发送');
  let done!: (result: unknown) => void;
  f.momentDetail.mockImplementationOnce(() => new Promise(resolve => { done = resolve; }));
  (state.retryMomentDetail as () => void)(); await flush();
  (state.filters as { keyword: string }).keyword = '其他'; done(detail); await flush();
  expect(state.momentDetailVisible).toBe(false); expect(state.momentDetail).toBeNull();
  expect(text(root)).not.toContain('新品详情');
  f.catalog.mockResolvedValueOnce({ list: [{ id: 5, name: '新品' }], count: 1 });
  await (state.loadRows as (page:number)=>Promise<void>)(1); await flush();
  f.momentDetail.mockImplementationOnce(() => new Promise(resolve => { done = resolve; }));
  (state.openMomentDetail as (row: unknown)=>void)((state.rows as unknown[])[0]); await flush();
  f.clear?.(); done(detail); await flush();
  expect(state.momentDetailVisible).toBe(false); expect(state.momentDetail).toBeNull();
 });

 it('loads real channel categories, uses zero as a category, and keeps name searches global', async () => {
  f.summary.mockResolvedValue(summary); f.actions.mockResolvedValue(emptyActions);
  f.catalog.mockResolvedValue({ list: [], count: 0 });
  f.categories.mockResolvedValueOnce([{ id: 12, name: '会展', sort: 1 }]);
  const { state, root } = mount(); await flush();
  state.activeSection = 'channel'; (state.changeSection as () => void)(); await flush();
  expect(state.channelCategories).toEqual([{ id: 12, name: '会展', sort: 1 }]);
  expect(state.channelCategoriesLoaded).toBe(true);
  const filters = state.filters as { keyword: string; category: number | '' };
  filters.category = 0; await (state.loadRows as (page: number) => Promise<void>)(1); await flush();
  expect(f.catalog).toHaveBeenLastCalledWith('channel', expect.objectContaining({ cate_id: 0 }));
  filters.keyword = '展'; await (state.loadRows as (page: number) => Promise<void>)(1); await flush();
  expect(f.catalog).toHaveBeenLastCalledWith('channel', expect.objectContaining({ cate_id: undefined, keyword: '展' }));
  expect(text(root)).toContain('按名称搜索全部分类');

  f.categories.mockRejectedValueOnce(Error('403'));
  await (state.loadChannelCategories as () => Promise<void>)(); await flush();
  expect(text(root)).toContain('渠道码分类不可用');
  expect(state.channelCategories).toEqual([]);
  let resolve!: (value: unknown) => void;
  f.categories.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  void (state.loadChannelCategories as () => Promise<void>)(); await flush();
  f.clear?.(); resolve([{ id: 99, name: '旧会话', sort: 1 }]); await flush();
  expect(state.channelCategoriesLoaded).toBe(false);
  expect(state.channelCategories).toEqual([]);
  expect(filters.category).toBe('');
 });

 it('renders and submits both group-send history filters and discards stale results on scope changes', async () => {
  f.summary.mockResolvedValue(summary); f.actions.mockResolvedValue(emptyActions);
  f.catalog.mockResolvedValue({ list: [], count: 0 });
  const { state, root } = mount(); await flush();
  state.activeSection = 'template'; (state.changeSection as () => void)(); await flush();
  expect(findAttr(root, 'placeholder', '全部群发对象')).toBeDefined();
  expect(findAttr(root, 'placeholder', '全部客户范围')).toBeDefined();
  const filters = state.filters as { keyword: string; templateType: number | '' | 'all'; clientType: number | '' };
  filters.templateType = 0; filters.clientType = 0; filters.keyword = '新品';
  f.catalog.mockResolvedValueOnce({ list: [{ id: 8, name: '新品', type: 0, client_type: 0, assigned_member_count: 3 }], count: 1 });
  await (state.loadRows as (page: number) => Promise<void>)(1); await flush();
  expect(f.catalog).toHaveBeenLastCalledWith('template', expect.objectContaining({ type: 0, client_type: 0, keyword: '新品', page: 1 }));
  expect(text(findClass(root, 'mobile-card')!)).toContain('对象类型客户群发客户范围全部客户');

  let resolve!: (value: unknown) => void;
  f.catalog.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  void (state.loadRows as (page: number) => Promise<void>)(2); await flush();
  filters.clientType = 1; await nextTick();
  resolve({ list: [{ id: 9, name: '旧筛选' }], count: 1 }); await flush();
  expect(state.rowsLoaded).toBe(false); expect(text(root)).not.toContain('旧筛选');
  await (state.loadRows as (page: number) => Promise<void>)(1); await flush();
  expect(f.catalog).toHaveBeenLastCalledWith('template', expect.objectContaining({ type: 0, client_type: 1, page: 1 }));
  f.clear?.(); await nextTick();
  expect(filters.templateType).toBe('all'); expect(filters.clientType).toBe('');
 });

 it('uses explicit all browsing, Shanghai relative/custom update time and stale date invalidation', async () => {
  f.summary.mockResolvedValue(summary); f.actions.mockResolvedValue(emptyActions);
  f.catalog.mockResolvedValue({ list: [], count: 0 });
  const { state, root } = mount(); await flush();
  state.activeSection = 'template'; (state.changeSection as () => void)(); await flush();
  expect(f.catalog).toHaveBeenLastCalledWith('template', expect.objectContaining({ type: 'all', time: '' }));
  expect(findAttr(root, 'placeholder', '更新时间（上海）')).toBeDefined();
  const filters = state.filters as { templateType: number | '' | 'all'; templateTimeMode: string; templateDateRange: [string,string] | null };
  filters.templateType = '';
  await (state.loadRows as (page: number) => Promise<void>)(1); await flush();
  expect(f.catalog).toHaveBeenLastCalledWith('template', expect.objectContaining({ type: 'all', time: '' }));
  filters.templateType = 0; filters.templateTimeMode = 'quarter';
  (state.changeTemplateTimeMode as () => void)(); await flush();
  expect(f.catalog).toHaveBeenLastCalledWith('template', expect.objectContaining({ type: 0, time: 'quarter', page: 1 }));

  filters.templateTimeMode = 'custom';
  const count = f.catalog.mock.calls.length;
  (state.changeTemplateTimeMode as () => void)(); await flush();
  expect(f.catalog.mock.calls).toHaveLength(count);
  expect(text(root)).toContain('请选择完整有效的上海更新时间范围');
  expect(findAttr(root, 'start-placeholder', '开始时间（上海）') ?? findAttr(root, 'startPlaceholder', '开始时间（上海）')).toBeDefined();
  filters.templateDateRange = ['2026/12/01 12:34', '2026/12/02 00:00'];
  f.catalog.mockResolvedValueOnce({ list: [{ id: 11, type: 0, name: '本地时钟', client_type: 0,
    update_time: Date.parse('2026-12-01T12:34:00+08:00') / 1000 }], count: 1 });
  (state.changeTemplateDates as () => void)(); await flush();
  expect(f.catalog).toHaveBeenLastCalledWith('template', expect.objectContaining({ type: 0, time: '2026/12/01 12:34-2026/12/02 00:00', page: 1 }));
  expect(text(findClass(root, 'mobile-card')!)).toContain('更新时间（上海）');
  expect(text(findClass(root, 'mobile-card')!)).toContain('12:34:00');

  let resolve!: (value: unknown) => void;
  f.catalog.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  void (state.loadRows as (page: number) => Promise<void>)(2); await flush();
  // Even mutating one slot of the picker array must revoke the pending read.
  filters.templateDateRange![0] = '2026/12/01 13:34'; await nextTick();
  resolve({ list: [{ id: 12, name: '旧日期' }], count: 1 }); await flush();
  expect(state.rowsLoaded).toBe(false); expect(text(root)).not.toContain('旧日期');

  filters.templateDateRange = null; (state.changeTemplateDates as () => void)(); await flush();
  expect(filters.templateTimeMode).toBe('');
  expect(f.catalog).toHaveBeenLastCalledWith('template', expect.objectContaining({ type: 0, time: '', page: 1 }));
  filters.templateTimeMode = 'today'; f.clear?.(); await nextTick();
  expect(filters.templateType).toBe('all'); expect(filters.templateTimeMode).toBe(''); expect(filters.templateDateRange).toBeNull();
 });

 it('distinguishes unavailable results from successful empty results and ignores stale responses', async () => {
  f.summary.mockRejectedValueOnce(Error('403')).mockResolvedValue(summary);
  f.catalog.mockRejectedValueOnce(Error('403')).mockResolvedValue({ list: [], count: 0 });
  f.actions.mockRejectedValueOnce(Error('404')).mockResolvedValue(emptyActions);
  f.welcome.mockRejectedValueOnce(Error('404')).mockResolvedValue(emptyWelcome);
  const { root, state } = mount(); await flush();
  expect(text(root)).toContain('企业微信概览不可用'); expect(text(root)).toContain('企业微信目录不可用'); expect(text(root)).toContain('动作台账不可用');
  expect(text(root)).not.toContain('共 0 条'); expect(text(root)).not.toContain('暂无后置动作');
  await (state.refreshViews as () => Promise<void>)(); await flush();
  expect(text(root)).toContain('共 0 条'); expect(text(root)).toContain('暂无后置动作');
  f.actions.mockRejectedValueOnce(Error('network')); await (state.loadActions as (page: number) => Promise<void>)(1); await flush();
  expect(text(findClass(root, 'action-card')!)).toContain('动作台账不可用'); expect(text(findClass(root, 'action-card')!)).not.toContain('暂无后置动作');
  await (state.loadActions as (page: number) => Promise<void>)(1); await flush(); expect(text(findClass(root, 'action-card')!)).toContain('暂无后置动作');
  state.activeSection = 'welcome'; (state.changeSection as () => void)(); await flush();
  expect(text(root)).toContain('欢迎语列表不可用'); expect(text(root)).not.toContain('暂无欢迎语');
  await (state.loadWelcome as (page: number) => Promise<void>)(1); await flush(); expect(text(root)).toContain('暂无欢迎语');
  let resolve!: (value: unknown) => void; f.catalog.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  state.activeSection = 'member'; (state.loadRows as (page: number) => Promise<void>)(1); await flush();
  (state.filters as { keyword: string }).keyword = 'changed'; await nextTick(); resolve({ list: [], count: 0 }); await flush();
  expect(text(root)).toContain('目录尚未加载');
  f.clear?.(); await nextTick(); expect(text(root)).toContain('概览尚未加载'); expect(text(root)).not.toContain('暂无后置动作');
 });
});
