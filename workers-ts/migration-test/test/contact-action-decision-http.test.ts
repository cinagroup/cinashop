import {Hono} from 'hono';
import {describe,it,expect,vi} from 'vitest';
import type {Env,AppVariables} from '@/env';
import {captureActionIntent,matchesOriginalActionWire} from '@/services/work/ContactActionIntentProtocol';
import {registerContactActionDecisionRoutes,type ContactActionDecisionHttpPorts} from '../../src/controllers/api/v1/ContactActionDecisionHttp';

const requestId='01234567-89ab-4cde-8fab-0123456789ab',nonce='12345678-1234-4234-8234-123456789abc';
const observation={corpId:'corp',actionId:23,actionKey:'a'.repeat(64),actionVersion:7,actionType:'AUTO_TAG',status:'UNKNOWN',attemptCount:2,dispatchCount:3,updateTime:123,leaseVersion:2,observedStateHash:'b'.repeat(64)};
const rawBody=' { "request_key":"'+requestId+'", "operation":"CLOSE", "reason":"a valid reason 雪" }\n';
const captured=captureActionIntent(observation,{actorId:5,corpId:'corp',scopeKey:'c'.repeat(64),ownerNonce:nonce},{body:rawBody});
const {ownerNonce:discard,...reference}=captured.pending;void discard;
const json={'content-type':'application/json'};
const headers={...json,'If-Contact-Action-Reference':JSON.stringify(reference),'If-Contact-Action-Context':captured.wire.context,'If-Contact-Action-Key':reference.actionKey,'If-Contact-Action-Version':String(reference.actionVersion),'If-Contact-Action-Observation':reference.observedStateHash,'Idempotency-Key':requestId};
function setup(auth=true){
 const app=new Hono<{Bindings:Env;Variables:AppVariables}>(),r=new Hono<{Bindings:Env;Variables:AppVariables}>();
 const envelope={version:1,kind:'action-reservation',reservation:null,authorization:'HOLD'};
 const discover=vi.fn(async(..._args:unknown[])=>envelope),reserve=vi.fn(async(..._args:unknown[])=>envelope),settle=vi.fn(async(..._args:unknown[])=>envelope),outcome=vi.fn(async(..._args:unknown[])=>({version:1,kind:'action-outcome',requestId,fingerprint:reference.fingerprint,receipt:null,authorization:'HOLD'})),write=vi.fn(async(..._args:unknown[])=>({version:1,kind:'recorded'}));
 const ports={adminAuth:async(c:any,next:()=>Promise<void>)=>{if(!auth)return new Response('unauthorized',{status:401});c.set('adminId',5);c.set('socketAuthVersion','server-auth');c.set('socketTokenExp',4000000000);c.set('container',{} as never);await next();},discover,reserve,settle,outcome,write} as unknown as ContactActionDecisionHttpPorts;
 registerContactActionDecisionRoutes(r,ports);app.route('/adminapi',r);app.onError(()=>new Response('invalid',{status:400}));return {app,discover,reserve,settle,outcome,write};
}
const base='/adminapi/work/contact_action';
describe('registered contact action decision HTTP candidate (mock ports)',()=>{
 it('forwards authenticated discovery and exact public reference for reserve, void and read-only outcome',async()=>{
  const x=setup();expect((await x.app.request(base+'/reservation')).status).toBe(200);
  expect((await x.app.request(base+'/reservation',{method:'POST',headers:json,body:JSON.stringify(reference)})).status).toBe(200);
  expect((await x.app.request(base+'/reservation/settle',{method:'POST',headers:json,body:JSON.stringify({reference,action:'void'})})).status).toBe(200);
  expect((await x.app.request(base+'/outcome',{method:'POST',headers:json,body:JSON.stringify(reference)})).status).toBe(200);
  expect(x.discover).toHaveBeenCalledOnce();expect(x.reserve.mock.calls[0]?.[2]).toEqual(reference);expect(x.settle.mock.calls[0]?.slice(2)).toEqual([reference,'void']);expect(x.outcome.mock.calls[0]?.[2]).toEqual(reference);
 });
 it('forwards the untouched UTF-8 body and canonical wire path',async()=>{
  const x=setup();const result=await x.app.request(base+'/23/decision-v230',{method:'POST',headers,body:rawBody});expect(result.status).toBe(200);expect(x.write).toHaveBeenCalledOnce();
  const wire=x.write.mock.calls[0]?.[3];expect(wire).toEqual(captured.wire);expect(matchesOriginalActionWire(captured.pending,wire)).toBe(true);
 });
 it('rejects changed identity, canonical target, context, version, observation, key and request ID before the writer',async()=>{
  const x=setup();const cases:[string,Record<string,string>][]=[
   [base+'/023/decision-v230',headers],[base+'/23/decision-v230?x=1',headers],
   [base+'/23/decision-v230',{...headers,'If-Contact-Action-Context':'"'+'d'.repeat(64)+'"'}],
   [base+'/23/decision-v230',{...headers,'If-Contact-Action-Version':'07'}],
   [base+'/23/decision-v230',{...headers,'If-Contact-Action-Key':'d'.repeat(64)}],
   [base+'/23/decision-v230',{...headers,'If-Contact-Action-Observation':'d'.repeat(64)}],
   [base+'/23/decision-v230',{...headers,'Idempotency-Key':nonce}],
   [base+'/23/decision-v230',{...headers,'If-Contact-Action-Reference':JSON.stringify({...reference,actorId:6})}],
   [base+'/23/decision-v230',{...headers,'If-Contact-Action-Reference':JSON.stringify(reference).replace('{','{ ')}],
  ];
  for(const [path,h] of cases)expect((await x.app.request(path,{method:'POST',headers:h,body:rawBody})).status).not.toBe(200);
  expect(x.write).not.toHaveBeenCalled();
 });
 it('rejects malformed UTF-8, BOM, excessive body, wrong media type, and missing authentication',async()=>{
  const x=setup();for(const body of [new Uint8Array([0xc3,0x28]),new Uint8Array([0xef,0xbb,0xbf,0x7b,0x7d]),'x'.repeat(32769)])expect((await x.app.request(base+'/23/decision-v230',{method:'POST',headers,body})).status).not.toBe(200);
  expect((await x.app.request(base+'/23/decision-v230',{method:'POST',headers:{...headers,'content-type':'text/plain'},body:rawBody})).status).not.toBe(200);
  const unauthorized=setup(false);expect((await unauthorized.app.request(base+'/reservation')).status).toBe(401);expect(x.write).not.toHaveBeenCalled();expect(unauthorized.discover).not.toHaveBeenCalled();
 });
 it('rejects extra reference fields, unknown settlement and query before gateway calls',async()=>{
  const x=setup();for(const [path,value] of [[base+'/reservation',{...reference,body:rawBody}],[base+'/reservation/settle',{reference,action:'retry'}],[base+'/outcome?x=1',reference]] as const)expect((await x.app.request(path,{method:'POST',headers:json,body:JSON.stringify(value)})).status).not.toBe(200);
  expect(x.reserve).not.toHaveBeenCalled();expect(x.settle).not.toHaveBeenCalled();expect(x.outcome).not.toHaveBeenCalled();
 });
});
