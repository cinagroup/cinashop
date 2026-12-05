import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';

const mock = vi.hoisted(() => ({ token: 'token', send: vi.fn() }));
vi.mock('axios',()=>{
 let reservation:Record<string,unknown>|null=null;
 const envelope=(value:unknown)=>({status:200,headers:{},data:{status:200,msg:'ok',data:{version:1,kind:'welcome-reservation',reservation:value,authorization:'HOLD'}}});
 return {default:{create:()=>({request:(config:{url:string;method:string;data?:string})=>{
  if(config.url==='/work/welcome/reservation'&&config.method==='GET')return Promise.resolve(envelope(null));
  if(config.url==='/work/welcome/reservation'&&config.method==='POST'){const x=JSON.parse(config.data!);reservation={requestId:x.requestId,fingerprint:x.fingerprint,operation:x.operation,welcomeId:x.welcomeId,expectedRevision:x.expectedRevision,actorId:4,corpId:'corp',state:'reserved'};return Promise.resolve(envelope(reservation));}
  if(config.url==='/work/welcome/reservation/settle')return Promise.resolve(envelope({...reservation,state:'acknowledged'}));return mock.send(config);
 }}),isAxiosError:()=>false}};
});
vi.mock('@/utils/welcomePendingStore', async (importOriginal) => { const actual=await importOriginal<typeof import('@/utils/welcomePendingStore')>(); const fixture = await import('../../../workers-ts/migration-test/test/welcome-pending-memory.fixture'); return { ...actual, createWelcomePendingStore: () => fixture.pendingMemory(), welcomeWireFingerprint: async () => 'c'.repeat(64) }; });
vi.mock('@/utils/auth', () => ({ getToken: () => mock.token, clearAuth: () => { mock.token = ''; } }));
import { installWelcomeRouterBridge, getWelcomeRouterGate, noteEnterpriseWechatPreviewCache, noteWelcomePageLeave } from '../src/api/welcomeRouterBridge';
import { useWelcomeCrud } from '../src/api/useWelcomeCrud';

function makeWindow(search = ''): Window {
  const w = new EventTarget() as Window;
  Object.defineProperties(w, {
    indexedDB: { value: {} }, navigator: { value: {locks:{}} }, crypto: { value: globalThis.crypto },
    location: { value: { pathname: '/operations/work', search }, configurable: true },
    localStorage: { value: { getItem: (key: string) => key === 'admin_token' ? mock.token : null } },
  });
  return w;
}
function makeRouter(): Router {
  return createRouter({ history: createMemoryHistory(), routes: [
    { path: '/operations/work', name: 'operations-work', component: {} },
    { path: '/dashboard', name: 'dashboard', component: {} },
  ] });
}
const ok = (data: unknown) => ({ status: 200, data: { status: 200, msg: 'ok', data }, headers: {} });
const context = () => ok({ version: 2, kind: 'welcome-context', scopeKey: 'a'.repeat(64), actorId:4, corpId:'corp', authorization: 'HOLD' });
const recovery = () => ok({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});
const form = { type: 0, content: 'hello', attachments: [], userids: [], sort: 0 };
async function open() {
  const w = makeWindow(), router = makeRouter(), gate = installWelcomeRouterBridge(router, w);
  noteEnterpriseWechatPreviewCache(false, w);
  await router.push('/operations/work'); await router.isReady();
  return { w, router, gate };
}
beforeEach(() => { mock.token = 'token'; mock.send.mockReset(); });

describe('window retained bridge on actual vue-router memory history', () => {
  it('fails closed until router and actual API cache report; cached preview true is sticky', async () => {
    const w = makeWindow(), r = makeRouter(), g = installWelcomeRouterBridge(r, w);
    expect(g.allowed()).toBe(false); await r.push('/operations/work'); expect(g.allowed()).toBe(false);
    noteEnterpriseWechatPreviewCache(true, w); noteEnterpriseWechatPreviewCache(false, w);
    expect(g.allowed()).toBe(false);
    const initialPreview = makeWindow('?preview=1'), r2 = makeRouter(), g2 = installWelcomeRouterBridge(r2, initialPreview);
    noteEnterpriseWechatPreviewCache(false, initialPreview); await r2.push('/operations/work'); initialPreview.location.search = '';
    expect(g2.allowed()).toBe(false);
  });
  it('installs once, rejects a second router and removes only a page subscription', async () => {
    const { w, router, gate } = await open(); let n = 0;
    expect(installWelcomeRouterBridge(router, w)).toBe(gate); expect(getWelcomeRouterGate(w)).toBe(gate);
    expect(() => installWelcomeRouterBridge(makeRouter(), w)).toThrow('welcome_router_already_bound');
    const remove = gate.subscribe(() => n++); await router.push('/dashboard'); expect(n).toBeGreaterThan(0); remove();
    const saved = n; await router.push('/operations/work'); expect(n).toBe(saved); expect(gate.allowed()).toBe(true);
  });
  it('invalidates on same-route preview and prevents late ACK even after rapid return', async () => {
    const { w, router, gate } = await open(); const ui = useWelcomeCrud({ realMode: true, target: w });
    let finish!: (value: unknown) => void;
    mock.send.mockResolvedValueOnce(context()).mockResolvedValueOnce(recovery()).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await ui.loadContext(); ui.prepareCreate(form); const result = ui.submit();
    await vi.waitFor(() => expect(mock.send).toHaveBeenCalledTimes(3));
    const first = router.push('/operations/work?preview=1'), second = router.push('/operations/work');
    await Promise.all([first, second]);
    expect(ui.state.value.phase).toBe('invalidated'); expect(ui.state.value.pending).toBeNull();
    finish(ok({})); await expect(result).rejects.toThrow();
    expect(gate.getState().eligible).toBe(true); await expect(ui.loadContext()).rejects.toThrow(); ui.dispose();
  });
  it('invalidates when leaving and on explicit mode false/true without clearing pending intent', async () => {
    const { w, router } = await open(); const first = useWelcomeCrud({ realMode: true, target: w });
    mock.send.mockResolvedValueOnce(context()).mockResolvedValueOnce(recovery()).mockRejectedValueOnce(new Error('timeout'));
    await first.loadContext(); first.prepareCreate(form); await expect(first.submit()).rejects.toThrow();
    first.updateMode(false); first.updateMode(true); await router.push('/dashboard'); first.dispose();
    await router.push('/operations/work'); const second = useWelcomeCrud({ realMode: true, target: w });
    expect(second.state.value.phase).toBe('invalidated'); expect(second.state.value.pending).toBeNull();
    await expect(second.loadContext()).rejects.toThrow(); second.dispose();
  });
  it('revokes before an aborted navigation and recovers eligibility without resurrecting state', async () => {
    const { w, router, gate } = await open(); const ui = useWelcomeCrud({ realMode: true, target: w });
    mock.send.mockResolvedValueOnce(context()); await ui.loadContext(); ui.prepareCreate(form);
    router.beforeEach(to => to.query.abort === '1' ? false : true);
    const v = gate.getState().version; await router.push('/operations/work?abort=1');
    expect(gate.getState().version).toBeGreaterThan(v); expect(gate.getState().navigating).toBe(false);
    expect(gate.allowed()).toBe(true); expect(ui.state.value.phase).toBe('invalidated'); ui.dispose();
  });
  it('page leave revokes synchronously before an async leave guard and settles an abort', async () => {
    const { w, router, gate } = await open(); const ui = useWelcomeCrud({ realMode: true, target: w });
    mock.send.mockResolvedValueOnce(context()); await ui.loadContext(); ui.prepareCreate(form);
    let entered!: () => void, finish!: (v: boolean) => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    router.currentRoute.value.matched[0]!.leaveGuards.add(to => {
      noteWelcomePageLeave(to, w); entered(); return new Promise<boolean>(resolve => { finish = resolve; });
    });
    const navigation = router.push('/dashboard'); await started;
    expect(gate.getState().navigating).toBe(true); expect(gate.allowed()).toBe(false);
    expect(ui.state.value.phase).toBe('invalidated'); finish(false); await navigation;
    expect(gate.getState().navigating).toBe(false); expect(gate.allowed()).toBe(true); ui.dispose();
  });
  it('redirect-to-current does not strand navigation and does not reuse old context', async () => {
    const { w, router, gate } = await open(); const ui = useWelcomeCrud({ realMode: true, target: w });
    mock.send.mockResolvedValueOnce(context()); await ui.loadContext();
    router.beforeEach(to => to.query.redirect === '1' ? '/operations/work' : true);
    await router.push('/operations/work?redirect=1');
    expect(gate.getState().navigating).toBe(false); expect(gate.allowed()).toBe(true);
    expect(ui.state.value.phase).toBe('invalidated'); ui.dispose();
  });
  it('a same-window session event invalidates all handles and page subscribers', async () => {
    const { w, gate } = await open(); const one = useWelcomeCrud({ realMode: true, target: w });
    const two = useWelcomeCrud({ realMode: true, target: w }); mock.send.mockResolvedValueOnce(context());
    await one.loadContext(); let calls = 0; const unsubscribe = gate.subscribe(() => calls++);
    w.dispatchEvent(new Event('admin-session-changed')); expect(calls).toBeGreaterThan(0);
    expect(one.state.value.phase).toBe('invalidated'); expect(two.state.value.phase).toBe('invalidated');
    unsubscribe(); one.dispose(); two.dispose();
  });
});
