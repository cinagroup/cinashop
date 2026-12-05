import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ token: 'account-one', send: vi.fn(), win: null as EventTarget | null }));
vi.mock('axios', () => {
 let reservation:Record<string,unknown>|null=null;
 const envelope=(value:unknown)=>({status:200,headers:{},data:{status:200,msg:'ok',data:{version:1,kind:'welcome-reservation',reservation:value,authorization:'HOLD'}}});
 return {default:{create:()=>({request:(config:{url:string;method:string;data?:string})=>{
  if(config.url==='/work/welcome/reservation'&&config.method==='GET')return Promise.resolve(envelope(null));
  if(config.url==='/work/welcome/reservation'&&config.method==='POST'){const x=JSON.parse(config.data!);reservation={requestId:x.requestId,fingerprint:x.fingerprint,operation:x.operation,welcomeId:x.welcomeId,expectedRevision:x.expectedRevision,actorId:4,corpId:'corp',state:'reserved'};return Promise.resolve(envelope(reservation));}
  if(config.url==='/work/welcome/reservation/settle')return Promise.resolve(envelope({...reservation,state:'acknowledged'}));
  return mocks.send(config);
 }}),isAxiosError:(x:{isAxiosError?:boolean})=>!!x?.isAxiosError}};
});
vi.mock('@/utils/welcomePendingStore', async (importOriginal) => { const actual=await importOriginal<typeof import('@/utils/welcomePendingStore')>(); const fixture = await import('../../../workers-ts/migration-test/test/welcome-pending-memory.fixture'); return { ...actual, createWelcomePendingStore: () => fixture.pendingMemory(), welcomeWireFingerprint: async () => 'c'.repeat(64) }; });
vi.mock('@/utils/auth', () => ({ getToken: () => mocks.token, clearAuth: () => { mocks.token = ''; mocks.win?.dispatchEvent(new Event('admin-session-changed')); } }));
import { useWelcomeCrud } from '../src/api/useWelcomeCrud';
import { createMemoryHistory, createRouter } from 'vue-router';
import { installWelcomeRouterBridge, noteEnterpriseWechatPreviewCache } from '../src/api/welcomeRouterBridge';

const scope = 'a'.repeat(64), digest = 'b'.repeat(64);
const body = { type: 0, content: 'hello', attachments: [], userids: ['u', 'u'], sort: 0 };
const ok = (data: unknown, headers: Record<string, string> = {}) => ({ status: 200, data: { status: 200, msg: 'ok', data }, headers });
async function target(): Promise<Window> {
  const value = new EventTarget() as Window;
  Object.defineProperties(value, { indexedDB: { value: {} }, navigator: { value: { locks: {} } }, crypto: { value: globalThis.crypto }, localStorage: { value: { getItem: (key: string) => key === 'admin_token' ? mocks.token : null } }, location: { value: { pathname: '/operations/work', search: '' }, configurable: true } });
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/operations/work', name: 'operations-work', component: {} }] });
  installWelcomeRouterBridge(router, value); noteEnterpriseWechatPreviewCache(false, value);
  await router.push('/operations/work'); await router.isReady();
  return value;
}
const context = () => ok({ version: 2, kind: 'welcome-context', scopeKey: scope, actorId: 4, corpId: 'corp', authorization: 'HOLD' });
const recovery = () => ok({version:1,kind:'welcome-recovery-context',actorId:4,corpId:'corp',authorization:'HOLD'});

describe('welcome Vue composable candidate', () => {
  beforeEach(() => { mocks.token = 'account-one'; mocks.send.mockReset(); });
  afterEach(() => { mocks.win = null; vi.unstubAllGlobals(); });
  it('uses validated context and preserves an uncertain write for an explicit same-key retry', async () => {
    const win = await target(), ui = useWelcomeCrud({ realMode: true, target: win });
    mocks.send.mockResolvedValueOnce(context()).mockResolvedValueOnce(recovery()).mockRejectedValueOnce(new Error('timeout'));
    await ui.loadContext();
    ui.prepareCreate(body);
    await expect(ui.submit()).rejects.toThrow();
    expect(ui.state.value.phase).toBe('uncertain');
    expect(ui.canRetry.value).toBe(true);
    const first = mocks.send.mock.calls[2]![0];
    const key = first.headers['Idempotency-Key'];
    mocks.send.mockResolvedValueOnce(ok({ version: 1, kind: 'replayed', operation: 'create', requestId: key, welcomeId: 7, revision: 1, ownerDigest: digest, authorization: 'HOLD' }));
    await ui.retry();
    expect(mocks.send.mock.calls[3]![0]).toEqual(first);
    expect(ui.state.value.phase).toBe('awaiting-ack');
    expect(ui.state.value.receipt?.authorization).toBe('HOLD');
    ui.dispose();
  });

  it('hides pending and rejects an old response after session replacement', async () => {
    const win = await target(), ui = useWelcomeCrud({ realMode: true, target: win });
    let finish!: (response: unknown) => void;
    mocks.send.mockResolvedValueOnce(context()).mockResolvedValueOnce(recovery()).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await ui.loadContext(); ui.prepareCreate(body);
    const result = ui.submit();
    await vi.waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(3));
    mocks.token = 'account-two'; win.dispatchEvent(new Event('admin-session-changed'));
    expect(ui.state.value.phase).toBe('invalidated');
    expect(ui.state.value.pending).toBeNull();
    finish(ok({}));
    await expect(result).rejects.toThrow();
    expect(ui.state.value.phase).toBe('invalidated');
    expect(ui.canStart.value).toBe(false);
    ui.dispose();
  });

  it('refuses preview mode without issuing a request', async () => {
    const win = await target(); Object.defineProperty(win, 'location', { value: { pathname: '/operations/work', search: '?preview=1' } });
    const ui = useWelcomeCrud({ realMode: true, target: win });
    await expect(ui.loadContext()).rejects.toThrow('welcome_live_mode_unavailable');
    expect(mocks.send).not.toHaveBeenCalled();
    ui.dispose();
  });

  it('retains unknown same-key intent across a component remount in one window', async () => {
    const win = await target(), first = useWelcomeCrud({ realMode: true, target: win });
    mocks.send.mockResolvedValueOnce(context()).mockResolvedValueOnce(recovery()).mockRejectedValueOnce(new Error('timeout'));
    await first.loadContext(); first.prepareCreate(body);
    await expect(first.submit()).rejects.toThrow();
    const wire = mocks.send.mock.calls[2]![0];
    first.dispose();
    const second = useWelcomeCrud({ realMode: true, target: win });
    expect(second.state.value.phase).toBe('uncertain');
    expect(second.canRetry.value).toBe(true);
    expect(() => second.prepareCreate(body)).toThrow();
    mocks.send.mockResolvedValueOnce(ok({ version: 1, kind: 'replayed', operation: 'create', requestId: wire.headers['Idempotency-Key'], welcomeId: 7, revision: 1, ownerDigest: digest, authorization: 'HOLD' }));
    await second.retry();
    expect(mocks.send.mock.calls[3]![0]).toEqual(wire);
    second.dispose();
  });

  it('does not send a prepared command through a disposed component', async () => {
    const win = await target(), ui = useWelcomeCrud({ realMode: true, target: win });
    mocks.send.mockResolvedValueOnce(context());
    await ui.loadContext(); ui.prepareCreate(body); ui.dispose();
    await expect(ui.submit()).rejects.toThrow('welcome_completion_stale');
    expect(mocks.send).toHaveBeenCalledTimes(1);
    const replacement = useWelcomeCrud({ realMode: true, target: win });
    expect(replacement.state.value.phase).toBe('prepared');
    replacement.dispose();
  });

  it('rejects an old caller after unmount but retains a real acknowledgement for remount', async () => {
    const win = await target(), ui = useWelcomeCrud({ realMode: true, target: win });
    let finish!: (response: unknown) => void;
    mocks.send.mockResolvedValueOnce(context()).mockResolvedValueOnce(recovery()).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await ui.loadContext(); ui.prepareCreate(body);
    const result = ui.submit();
    await vi.waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(3));
    const wire = mocks.send.mock.calls[2]![0];
    ui.dispose();
    finish(ok({ version: 1, kind: 'written', operation: 'create', requestId: wire.headers['Idempotency-Key'], welcomeId: 7, revision: 1, ownerDigest: digest, authorization: 'HOLD' }));
    await expect(result).rejects.toThrow('welcome_completion_stale');
    const replacement = useWelcomeCrud({ realMode: true, target: win });
    expect(replacement.state.value.phase).toBe('awaiting-ack');
    expect(replacement.state.value.receipt?.welcomeId).toBe(7);
    expect(ui.state.value.receipt).toBeNull();
    replacement.dispose();
  });

  it('invalidates a write while preview changes and never returns stale success', async () => {
    const win = await target(), ui = useWelcomeCrud({ realMode: true, target: win });
    let finish!: (response: unknown) => void;
    mocks.send.mockResolvedValueOnce(context()).mockResolvedValueOnce(recovery()).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await ui.loadContext(); ui.prepareCreate(body);
    const result = ui.submit();
    await vi.waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(3));
    const wire = mocks.send.mock.calls[2]![0];
    win.location.search = '?preview=1';
    // Simulate a router-driven pushState that omitted popstate: transport must
    // notice the changed route before the protocol consumes the response.
    finish(ok({ version: 1, kind: 'written', operation: 'create', requestId: wire.headers['Idempotency-Key'], welcomeId: 7, revision: 1, ownerDigest: digest, authorization: 'HOLD' }));
    await expect(result).rejects.toThrow();
    expect(ui.state.value.phase).toBe('invalidated');
    expect(ui.canStart.value).toBe(false);
    win.location.search = ''; ui.notifyRouteChange();
    await expect(ui.loadContext()).rejects.toThrow();
    ui.dispose();
  });

  it('dynamic mode change blocks a late success even after mode is re-enabled', async () => {
    const win = await target(), ui = useWelcomeCrud({ realMode: true, target: win });
    let finish!: (response: unknown) => void;
    mocks.send.mockResolvedValueOnce(context()).mockResolvedValueOnce(recovery()).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await ui.loadContext(); ui.prepareCreate(body);
    const result = ui.submit();
    await vi.waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(3));
    ui.updateMode(false); ui.updateMode(true); finish(ok({}));
    await expect(result).rejects.toThrow();
    expect(ui.state.value.phase).toBe('invalidated');
    ui.dispose();
  });

  it('clears the current session on HTTP 401 and hides an attempted write', async () => {
    const win = await target(); mocks.win = win; vi.stubGlobal('window', win);
    const ui = useWelcomeCrud({ realMode: true, target: win });
    mocks.send.mockResolvedValueOnce(context()).mockResolvedValueOnce(recovery()).mockRejectedValueOnce({ isAxiosError: true, response: { status: 401, data: {} } });
    await ui.loadContext(); ui.prepareCreate(body);
    await expect(ui.submit()).rejects.toThrow();
    expect(mocks.token).toBe('');
    expect(ui.state.value.phase).toBe('invalidated');
    expect(ui.state.value.pending).toBeNull();
    expect(ui.canStart.value).toBe(false);
    ui.dispose();
  });
});
