import {Hono} from 'hono';
import {describe,it,expect,vi} from 'vitest';
import type {AppVariables,Env} from '@/env';
import {registerBoundWelcomeCrudRoutes,type BoundWelcomeHttpPorts} from '../../src/controllers/api/v1/WelcomeBoundHttp';
import {renderWelcomeListCandidate} from '../../src/migrations/workWelcomeList';
const tag='a'.repeat(64);
function setup(deny=false){
 const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
 const list=vi.fn<BoundWelcomeHttpPorts<{corpId:string;scopeKey:string}>['listWelcome']>(async()=>({version:1,kind:'welcome-list',list:[],count:0,page:1,limit:15,authorization:'HOLD'}));
 const read=vi.fn<BoundWelcomeHttpPorts<{corpId:string;scopeKey:string}>['readWelcome']>(async()=>{throw Error('detail called');});
 registerBoundWelcomeCrudRoutes(app,{resolveRecoveryCorp:async()=> 'corp',discoverReservation:async()=>({version:1,kind:'welcome-reservation',reservation:null,authorization:'HOLD'}),reserveRequest:async()=>({version:1,kind:'welcome-reservation',reservation:null,authorization:'HOLD'}),settleReservation:async()=>({version:1,kind:'welcome-reservation',reservation:null,authorization:'HOLD'}),adminAuth:async(c,next)=>{if(deny)return c.text('denied',403);c.set('adminId',5);c.set('socketAuthVersion','a'.repeat(32));c.set('socketTokenExp',4000000000);c.set('container',{} as never);await next();},resolveScope:async()=>({corpId:'corp',scopeKey:tag}),contextKey:s=>s.scopeKey,contextCorp:s=>s.corpId,authorizeContext:async()=>({version:2,kind:'welcome-context',scopeKey:tag,actorId:5,corpId:'corp',authorization:'HOLD'}),readWelcome:read,writeWelcome:async()=>{throw Error('unexpected');},listWelcome:list});
 app.onError(()=>new Response('bad',{status:400}));return {app,list,read};
}
describe('scoped welcome list HTTP candidate (mock only)',()=>{
 it('uses the literal endpoint before detail and preserves repeated member query',async()=>{const x=setup();const r=await x.app.request('/work/welcome/list?page=1&limit=15&userids=a&userids=a&add_time=',{headers:{'If-Welcome-Context':`"${tag}"`}});expect(r.status).toBe(200);expect(await r.json()).toMatchObject({data:{kind:'welcome-list',count:0,authorization:'HOLD'}});expect(x.list.mock.calls[0]![3]).toEqual({page:1,limit:15,userids:['a','a'],add_time:''});expect(x.read).not.toHaveBeenCalled();});
 it('rejects unauthenticated, stale context and malformed pagination before the gateway',async()=>{const denied=setup(true);expect((await denied.app.request('/work/welcome/list')).status).toBe(403);expect(denied.list).not.toHaveBeenCalled();const x=setup();for(const suffix of ['', '?page=1&page=2','?limit=-1']){const h=suffix?`"${tag}"`:'"bad"';expect((await x.app.request('/work/welcome/list'+suffix,{headers:{'If-Welcome-Context':h}})).status).toBe(400);}expect(x.list).not.toHaveBeenCalled();});
 it('passes an unverified time value onward without fabricating a mapping',async()=>{const x=setup();await x.app.request('/work/welcome/list?add_time=today',{headers:{'If-Welcome-Context':`"${tag}"`}});expect(x.list.mock.calls[0]![3].add_time).toBe('today');});
 it('renders fixed profile, full filtered-set integrity check, corp member join and shared statement',()=>{const s=renderWelcomeListCandidate('welcome_writer');expect(s).toContain('wcb_welcome_profile_v220()');expect(s).toContain('count(*) FILTER(WHERE invalid)');expect(s).toContain('m.corp_id COLLATE "C"=p_corp COLLATE "C"');expect(s).toContain("IF p_add_time<>'' THEN RAISE EXCEPTION");expect(s).toContain('FROM selected;');expect(()=>renderWelcomeListCandidate('x;DROP')).toThrow();});
});
