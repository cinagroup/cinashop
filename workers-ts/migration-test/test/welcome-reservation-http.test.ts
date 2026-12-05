import {Hono} from 'hono';
import {describe,it,expect,vi} from 'vitest';
import type {AppVariables,Env} from '@/env';
import {registerWelcomeReservationRoutes,type WelcomeReservationHttpPorts} from '../../src/controllers/api/v1/WelcomeReservationHttp';
const id='01234567-89ab-4cde-8fab-0123456789ab',fingerprint='a'.repeat(64);
const ref={version:1,requestId:id,fingerprint,operation:'create',welcomeId:0,expectedRevision:0};
function setup(prefix=''){
 const app=new Hono<{Bindings:Env;Variables:AppVariables}>(),routes=new Hono<{Bindings:Env;Variables:AppVariables}>();
 const discover=vi.fn<WelcomeReservationHttpPorts['discoverReservation']>(async()=>({version:1,kind:'welcome-reservation',reservation:null,authorization:'HOLD'}));
 const reserve=vi.fn<WelcomeReservationHttpPorts['reserveRequest']>(async()=>({version:1,kind:'welcome-reservation',reservation:null,authorization:'HOLD'}));
 const settle=vi.fn<WelcomeReservationHttpPorts['settleReservation']>(async()=>({version:1,kind:'welcome-reservation',reservation:null,authorization:'HOLD'}));
 registerWelcomeReservationRoutes(routes,{adminAuth:async(c,next)=>{c.set('adminId',5);c.set('socketAuthVersion','auth');c.set('socketTokenExp',4000000000);c.set('container',{} as never);await next();},resolveRecoveryCorp:async()=> 'corp',discoverReservation:discover,reserveRequest:reserve,settleReservation:settle});
 app.route(prefix||'/',routes);app.onError(()=>new Response('bad',{status:400}));return {app,discover,reserve,settle};
}
describe('reservation HTTP source candidate (no DB)',()=>{
 it('supports discovery and explicit reserve/settle under a fixed mount',async()=>{const x=setup('/adminapi');expect((await x.app.request('/adminapi/work/welcome/reservation')).status).toBe(200);expect((await x.app.request('/adminapi/work/welcome/reservation',{method:'POST',body:JSON.stringify(ref)})).status).toBe(200);expect((await x.app.request('/adminapi/work/welcome/reservation/settle',{method:'POST',body:JSON.stringify({...ref,action:'void'})})).status).toBe(200);expect(x.discover).toHaveBeenCalledOnce();expect(x.reserve.mock.calls[0]![3]).toEqual(ref);expect(x.settle.mock.calls[0]!.slice(3)).toEqual([ref,'void']);});
 it('rejects identity injection, invalid revisions, query and wrong paths before the port',async()=>{const x=setup();for(const [path,body] of [['/work/welcome/reservation',JSON.stringify({...ref,actorId:5})],['/work/welcome/reservation',JSON.stringify({...ref,operation:'update'})],['/work/welcome/reservation?x=1',JSON.stringify(ref)],['/work/welcome/reservation/settle',JSON.stringify({...ref,action:'forget'})],['/work/welcome/reservation/settle',JSON.stringify({requestId:id,fingerprint,action:'void'})],['/work/welcome/reservation/settle',JSON.stringify({...ref,operation:'update',action:'void'})]] as const)expect((await x.app.request(path,{method:'POST',body})).status).not.toBe(200);expect(x.reserve).not.toHaveBeenCalled();expect(x.settle).not.toHaveBeenCalled();});
});
