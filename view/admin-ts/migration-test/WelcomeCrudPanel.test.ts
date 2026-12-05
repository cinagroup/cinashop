import { computed, createRenderer, h, nextTick, ref, shallowRef } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WelcomeClientState } from '@/utils/welcomeCrudProtocol';

const fixture = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/api/useWelcomeCrud', () => ({ useWelcomeCrud: () => fixture.current }));
import WelcomeCrudPanel from '../src/pages/operations/WelcomeCrudPanel.vue';

type Node = {
  type: string; props: Record<string, unknown>; children: Node[]; parent: Node | null; text: string;
  value: string; checked: boolean; listeners: Record<string, (event: unknown) => void>;
  addEventListener: (name: string, fn: (event: unknown) => void) => void;
  removeEventListener: (name: string) => void;
};
function node(type: string, text = ''): Node {
  const listeners: Node['listeners'] = {};
  return { type, text, props: {}, children: [], parent: null, value: '', checked: false, listeners,
    addEventListener: (name, fn) => { listeners[name] = fn; },
    removeEventListener: name => { delete listeners[name]; },
  };
}
const renderer = createRenderer<Node, Node>({
  createElement: type => node(type), createText: text => node('#text', text), createComment: text => node('#comment', text),
  setText: (n, text) => { n.text = text; }, setElementText: (n, text) => { n.text = text; n.children = []; },
  patchProp: (n, key, _old, value) => { n.props[key] = value; if (key === 'value') n.value = String(value ?? ''); },
  insert: (child, parent, anchor) => { if (child.parent) child.parent.children = child.parent.children.filter(x => x !== child); child.parent = parent; const i = anchor ? parent.children.indexOf(anchor) : -1; if (i < 0) parent.children.push(child); else parent.children.splice(i, 0, child); },
  remove: child => { if (child.parent) child.parent.children = child.parent.children.filter(x => x !== child); child.parent = null; },
  parentNode: n => n.parent, nextSibling: n => { if (!n.parent) return null; const a = n.parent.children; return a[a.indexOf(n) + 1] ?? null; },
});
function flatten(root: Node): Node[] { return [root, ...root.children.flatMap(flatten)]; }
function text(root: Node): string { return root.text + root.children.map(text).join(''); }
function button(root: Node, label: string): Node { const n = flatten(root).find(x => x.type === 'button' && text(x) === label); if (!n) throw Error(`missing button: ${label}`); return n; }
async function click(n: Node) { const handler = n.props.onClick as (() => unknown) | undefined; if (!handler || n.props.disabled) throw Error('button unavailable'); handler(); await nextTick(); await Promise.resolve(); await nextTick(); }
function input(root: Node, suffix: string, value: string) { const n = flatten(root).find(x => x.props.id && String(x.props.id).endsWith(suffix)); if (!n) throw Error('input missing'); n.value = value; n.listeners.input?.({ target: n }); }
function changeCheckbox(root: Node) { const n = flatten(root).find(x => x.type === 'input' && x.props.type === 'checkbox'); if (!n) throw Error('checkbox missing'); n.checked = true; n.listeners.change?.({ target: n }); }

function setup(phase: WelcomeClientState['phase'] = 'ready') {
  const detail = { version: 1 as const, kind: 'welcome' as const, welcomeId: 7, revision: 3, ownerDigest: 'a'.repeat(64), data: { type: 1, content: null, attachments: null, userids: ['u', 'u'], sort: 0 }, authorization: 'HOLD' as const };
  const state = shallowRef<WelcomeClientState>({ phase, detail, receipt: null, pending: null, error: null });
  const prepareUpdate = vi.fn(() => { state.value = { ...state.value, phase: 'prepared', pending: { operation: 'update', requestId: 'k', welcomeId: 7, expectedRevision: 3, attempts: 0 } }; });
  const retry = vi.fn(async () => {});
  const ui = { state, canStart: computed(() => state.value.phase === 'ready' && !state.value.pending), canRetry: computed(() => state.value.phase === 'uncertain'), canRecover: computed(() => true), recover: vi.fn(async () => null), history: vi.fn(async () => []), prepareUpdate, retry,
    acknowledgeReceipt: vi.fn(async () => { state.value={...state.value,phase:'committed'}; }), voidReservation: vi.fn(async () => {}), loadContext: vi.fn(async () => {}), loadDetail: vi.fn(async () => detail), readReceiptDetail: vi.fn(async () => detail), prepareCreate: vi.fn(), prepareDelete: vi.fn(), discardPrepared: vi.fn(), submit: vi.fn(async () => {}), updateMode: vi.fn() };
  fixture.current = ui;
  const root = node('root'), selected = ref<number | null>(7), scope = ref<string | null>('a'.repeat(64));
  const app = renderer.createApp({ render: () => h(WelcomeCrudPanel, { liveMode: true, selectedId: selected.value, selectedScope: scope.value }) });
  app.mount(root);
  return { root, app, ui, state, selected, scope, detail };
}

describe('welcome panel interactions', () => {
  beforeEach(() => { fixture.current = null; });
  it('labels the confirmed receipt as the original request while another write remains unresolved', async () => {
    const f = setup('uncertain');
    f.state.value = { ...f.state.value, pending: null, receipt: { version: 1, kind: 'replayed', operation: 'create', requestId: '01234567-89ab-4cde-8fab-0123456789ab', welcomeId: 9, revision: 1, ownerDigest: 'a'.repeat(64), authorization: 'HOLD' } };
    await nextTick();
    expect(text(f.root)).toContain('已确认以下原请求');
    expect(text(f.root)).toContain('另有待核实写入');
    expect(button(f.root, '新建').props.disabled).toBeTruthy();
    expect(f.ui.prepareUpdate).not.toHaveBeenCalled();
    f.app.unmount();
  });
  it('requires an explicit receipt confirmation before releasing a held write', async () => {
    const f=setup('awaiting-ack');
    f.state.value={...f.state.value,receipt:{version:1,kind:'written',operation:'create',requestId:'01234567-89ab-4cde-8fab-0123456789ab',welcomeId:9,revision:1,ownerDigest:'a'.repeat(64),authorization:'HOLD'}};
    await nextTick(); expect(button(f.root,'新建').props.disabled).toBeTruthy();expect(f.ui.acknowledgeReceipt).not.toHaveBeenCalled();
    await click(button(f.root,'确认已核对存储回执'));expect(f.ui.acknowledgeReceipt).toHaveBeenCalledOnce();expect(f.state.value.phase).toBe('committed');f.app.unmount();
  });
  it('uses the receipt-bound readback operation after acknowledgment', async () => {
    const f=setup('committed');f.state.value={...f.state.value,receipt:{version:1,kind:'replayed',operation:'create',requestId:'01234567-89ab-4cde-8fab-0123456789ab',welcomeId:7,revision:1,ownerDigest:'a'.repeat(64),authorization:'HOLD'}};
    await nextTick();await click(button(f.root,'重新读取当前详情'));expect(f.ui.readReceiptDetail).toHaveBeenCalledOnce();expect(f.ui.loadDetail).not.toHaveBeenCalled();
    expect(text(f.root)).toContain('已读取当前详情');f.app.unmount();
  });
  it.each(['"u1,u2"','{"0":"u1","name":"u2"}'])('passes the explicitly reviewed string/object member input unchanged: %s',async userids=>{
    const f=setup();await click(button(f.root,'新建'));input(f.root,'-type','"3"');input(f.root,'-sort','"09"');input(f.root,'-userids',userids);
    const form=flatten(f.root).find(x=>x.type==='form')!;(form.props.onSubmit as (event:unknown)=>void)({preventDefault(){}});await nextTick();changeCheckbox(f.root);await nextTick();await click(button(f.root,'准备写入'));
    expect(f.ui.prepareCreate).toHaveBeenCalledWith({type:'3',content:'',attachments:[],userids:JSON.parse(userids),sort:'09'});f.app.unmount();
  });
  it('shows an unresolved-result warning on an already invalidated owner remount', async () => {
    const f = setup('invalidated');
    await nextTick();
    expect(text(f.root)).toContain('如曾发送写入，请另行核实结果');
    expect(button(f.root, '新建').props.disabled).toBeTruthy();
    expect(f.ui.prepareUpdate).not.toHaveBeenCalled();
    f.app.unmount();
  });
  it('confirms a new delete by target and revision without claiming an older prepared form', async () => {
    const f = setup();
    f.state.value = { ...f.state.value, phase: 'prepared', pending: { operation: 'delete', requestId: 'k', welcomeId: 7, expectedRevision: 3, attempts: 0 } };
    await nextTick();
    expect(text(f.root)).toContain('删除不携带正文，请核对记录编号和原版本');
    expect(text(f.root)).toContain('原版本 3');
    expect(text(f.root)).not.toContain('当前页面打开前已准备');
    f.app.unmount();
  });
  it('shows historical null, requires explicit replacement and preserves duplicate members', async () => {
    const f = setup();
    await click(button(f.root, '读取选中详情'));
    await click(button(f.root, '编辑已读取详情'));
    const form = flatten(f.root).find(x => x.type === 'form')!;
    (form.props.onSubmit as (event: unknown) => void)({ preventDefault() {} });
    await nextTick();
    expect(text(f.root)).toContain('历史内容不是文字');
    expect(f.ui.prepareUpdate).not.toHaveBeenCalled();
    input(f.root, '-content', '"new"'); input(f.root, '-attachments', '{}');
    (form.props.onSubmit as (event: unknown) => void)({ preventDefault() {} });
    await nextTick();
    expect(text(f.root)).toContain('解析结果可能改变');
    changeCheckbox(f.root); await nextTick();
    await click(button(f.root, '准备写入'));
    expect(f.ui.prepareUpdate).toHaveBeenCalledWith({ type: 1, content: 'new', attachments: {}, userids: ['u', 'u'], sort: 0 });
    expect(text(f.root)).toContain('原版本 3');
    f.app.unmount();
  });

  it('requires a fresh matching detail after the selected ID changes away and back', async () => {
    const f = setup();
    await click(button(f.root, '读取选中详情'));
    expect(button(f.root, '编辑已读取详情').props.disabled).toBeFalsy();
    f.selected.value = 8; await nextTick(); f.selected.value = 7; await nextTick();
    expect(button(f.root, '编辑已读取详情').props.disabled).toBeTruthy();
    await click(button(f.root, '读取选中详情'));
    expect(button(f.root, '编辑已读取详情').props.disabled).toBeFalsy();
    f.app.unmount();
  });

  it('rejects a late detail after A→B→A selection even though the ID matches again', async () => {
    const f = setup(); let finish!: (value: typeof f.detail) => void;
    f.ui.loadDetail.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const handler = button(f.root, '读取选中详情').props.onClick as () => void; handler();
    f.selected.value = 8; await nextTick(); f.selected.value = 7; await nextTick();
    finish(f.detail); await Promise.resolve(); await nextTick();
    expect(button(f.root, '编辑已读取详情').props.disabled).toBeTruthy();
    expect(text(f.root)).toContain('选择已变化');
    f.app.unmount();
  });

  it('requires a fresh matching detail when the list scope changes even for the same ID', async () => {
    const f = setup();
    await click(button(f.root, '读取选中详情'));
    expect(f.ui.loadDetail).toHaveBeenCalledWith(7, 'a'.repeat(64));
    expect(button(f.root, '编辑已读取详情').props.disabled).toBeFalsy();
    f.scope.value = 'b'.repeat(64); await nextTick();
    expect(button(f.root, '编辑已读取详情').props.disabled).toBeTruthy();
    f.app.unmount();
  });

  it('shows unknown without offering a new write and retries only the existing intent', async () => {
    const f = setup();
    f.state.value = { ...f.state.value, phase: 'uncertain', pending: { operation: 'update', requestId: 'k', welcomeId: 7, expectedRevision: 3, attempts: 1 } };
    await nextTick();
    expect(text(f.root)).toContain('结果尚未确认');
    expect(button(f.root, '新建').props.disabled).toBeTruthy();
    await click(button(f.root, '重试原意图'));
    expect(f.ui.retry).toHaveBeenCalledOnce();
    expect(f.ui.prepareUpdate).not.toHaveBeenCalled();
    f.app.unmount();
  });

  it('treats a rejected write as unknown rather than rendering a success receipt', async () => {
    const f = setup();
    f.state.value = { ...f.state.value, phase: 'prepared', pending: { operation: 'update', requestId: 'k', welcomeId: 7, expectedRevision: 3, attempts: 0 } };
    f.ui.submit.mockImplementationOnce(async () => { f.state.value = { ...f.state.value, phase: 'uncertain', pending: { ...f.state.value.pending!, attempts: 1 } }; throw Error('conflict'); });
    await nextTick(); await click(button(f.root, '确认写入'));
    expect(text(f.root)).toContain('结果尚未确认');
    expect(text(f.root)).not.toContain('收到存储回执');
    f.app.unmount();
  });
});
