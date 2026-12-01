import {createRenderer,h,nextTick,ref} from 'vue';
import {describe,it,expect,vi} from 'vitest';
import type {ActionRecoveryState,ContactActionDecisionClient} from '../src/api/contactActionDecision';
import ContactActionRecoveryPanel from '../src/pages/operations/ContactActionRecoveryPanel.vue';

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
const pending={version:1 as const,requestId:'00000001-0000-4000-8000-000000000000',fingerprint:'f'.repeat(64),actionId:301,actionKey:'a'.repeat(64),actionType:'WELCOME_SEND' as const,actionVersion:3,observedStateHash:'b'.repeat(64),operation:'CLOSE' as const,fromStatus:'UNKNOWN' as const,actorId:4,corpId:'corp',scopeKey:'c'.repeat(64),ownerNonce:'00000002-0000-4000-8000-000000000000'};
const receipt={version:1 as const,kind:'replayed' as const,requestId:pending.requestId,fingerprint:pending.fingerprint,actionId:301,actionKey:pending.actionKey,actionVersionBefore:3,actionVersionAfter:4,operation:'CLOSE' as const,fromStatus:'UNKNOWN' as const,toStatus:'CLOSED' as const,authorization:'HOLD' as const};
function setup(initial:Partial<ActionRecoveryState>={}) {
 let state:ActionRecoveryState={phase:'idle',pending:null,reservation:null,receipt:null,error:false,canAcknowledge:false,canVoid:false,...initial};
 const listeners=new Set<()=>void>();
 const methods={recover:vi.fn(async()=>{}),acknowledge:vi.fn(async()=>{}),voidPending:vi.fn(async()=>{}),submit:vi.fn(async()=>{}),retryOriginal:vi.fn(async()=>{}),prepare:vi.fn(async()=>{})};
 const client={...methods,getState:()=>state,subscribe:(f:()=>void)=>{listeners.add(f);return()=>listeners.delete(f);}} as unknown as ContactActionDecisionClient;
 const root=node('root'),eligible=ref(true),app=renderer.createApp({render:()=>h(ContactActionRecoveryPanel,{client,eligible:eligible.value})});app.mount(root);
 const update=async(next:Partial<ActionRecoveryState>)=>{state={...state,...next};for(const f of listeners)f();await nextTick();};
 return {root,app,methods,eligible,update,listeners};
}
describe('manual action recovery panel, candidate render host only',()=>{
 it('does not auto-discover, submit or retry and exposes only explicit recovery',async()=>{const f=setup();expect(text(f.root)).toContain('尚未核实原请求');expect(text(f.root)).toContain('业务处置提交尚未开放');await click(button(f.root,'核实待确认请求'));expect(f.methods.recover).toHaveBeenCalledOnce();expect(f.methods.submit).not.toHaveBeenCalled();expect(f.methods.prepare).not.toHaveBeenCalled();expect(f.methods.retryOriginal).not.toHaveBeenCalled();f.app.unmount();expect(f.listeners.size).toBe(0);});
 it('shows the exact original action/version and requires an explicit receipt acknowledgment',async()=>{const f=setup({phase:'awaiting-ack',pending,receipt,canAcknowledge:true});expect(text(f.root)).toContain('版本 3 → 4');expect(text(f.root)).toContain('不代表已重新调用企微');expect(f.methods.acknowledge).not.toHaveBeenCalled();await click(button(f.root,'确认已核对原请求回执'));expect(f.methods.acknowledge).toHaveBeenCalledOnce();expect(f.methods.voidPending).not.toHaveBeenCalled();f.app.unmount();});
 it('shows permanent cancellation separately and never clears or retries on missing outcome',async()=>{const f=setup({phase:'uncertain',pending,canVoid:true});expect(text(f.root)).toContain('未找到回执不代表没有生效');expect(text(f.root)).toContain('阻止原请求迟到写入');expect(f.methods.voidPending).not.toHaveBeenCalled();await click(button(f.root,'永久取消原未提交请求'));expect(f.methods.voidPending).toHaveBeenCalledOnce();expect(f.methods.retryOriginal).not.toHaveBeenCalled();f.app.unmount();});
 it('labels a competing request while displaying the original receipt',async()=>{const {ownerNonce:_,...p}=pending;void _;const f=setup({phase:'awaiting-ack',pending,receipt,reservation:{...p,requestId:'00000003-0000-4000-8000-000000000000',state:'reserved'},canAcknowledge:true});expect(text(f.root)).toContain('服务端另有活动请求');expect(text(f.root)).toContain('其他请求会继续保留');f.app.unmount();});
 it('hides identity-specific details and controls as soon as eligibility is revoked',async()=>{const f=setup({phase:'awaiting-ack',pending,receipt,canAcknowledge:true});f.eligible.value=false;await nextTick();expect(text(f.root)).not.toContain('动作 #301');expect(flatten(f.root).filter(n=>n.type==='button').length).toBe(1);expect(button(f.root,'核实待确认请求').props.disabled).toBeTruthy();f.app.unmount();});
 it('keeps an unavailable result unresolved and does not publish late error after leaving',async()=>{const f=setup({phase:'uncertain',pending});let reject!:(e:Error)=>void;f.methods.recover.mockImplementationOnce(()=>new Promise<void>((_r,j)=>{reject=j;}));await click(button(f.root,'核实待确认请求'));f.eligible.value=false;await nextTick();reject(Error('lost'));await Promise.resolve();await nextTick();expect(text(f.root)).not.toContain('暂时无法核实');expect(f.methods.submit).not.toHaveBeenCalled();f.app.unmount();});
});
