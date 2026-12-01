import {beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({events:[] as string[],mismatch:false,scope:'corpA',closed:0,run:vi.fn(),close:vi.fn(),sessionDb:null as any}));
vi.mock('../../src/services/work/EnterpriseWechatPurposeDatabase',()=>({
 captureWorkPurposeDatabaseTarget:async()=>{h.events.push('capture-main');return {database:'app'};},
 createWorkPurposeDatabaseSession:()=>{h.events.push('create-owned');return {db:h.sessionDb,close:async()=>{h.events.push('close-owned');h.closed++;}};},
 assertWorkPurposeDatabaseTarget:async()=>{h.events.push('check-owned');if(h.mismatch)throw Error('target_mismatch');},
}));
vi.mock('../../src/services/work/EnterpriseWechatWelcomeMediaRuntime',()=>({createWelcomeMediaRuntime:(_db:unknown,_env:unknown,scope:unknown)=>{h.events.push('create-runtime:'+JSON.stringify(scope));return {run:h.run,close:h.close};}}));
import {withMediaPurposeRuntime} from '../../src/services/work/EnterpriseWechatMediaPurposeRuntime';
const hold='11111111-1111-4111-8111-111111111111';
function main(){const tx={execute:vi.fn()};return {db:{transaction:async(f:(v:unknown)=>Promise<unknown>)=>{h.events.push('begin-main');const v=await f(tx);h.events.push('commit-main');return v;}}};}
const env={} as never;
beforeEach(()=>{h.events=[];h.mismatch=false;h.scope='corpA';h.closed=0;h.run=vi.fn(async()=>({kind:'hold',authorization:'HOLD'}));h.close=vi.fn(async()=>{h.events.push('close-runtime');});h.sessionDb={execute:async()=>{h.events.push('read-registered');return [{result:{version:1,kind:'registered',corpId:h.scope,authorization:'HOLD'}}];}};});
describe('media purpose wrapper, mocked session and runtime only',()=>{
 it('admits the owned session via Main before passing the registered scope and exact UUID/index',async()=>{
  const result=await withMediaPurposeRuntime(main() as never,env,'https://assets.example',w=>w.run({holdId:hold,index:3}));
  expect(result).toEqual({kind:'hold',authorization:'HOLD'});expect(h.run).toHaveBeenCalledTimes(1);expect(h.run).toHaveBeenCalledWith(hold,3);
  expect(h.events).toEqual(['begin-main','capture-main','create-owned','check-owned','commit-main','read-registered','create-runtime:{"corpId":"corpA","assetOrigin":"https://assets.example"}','close-runtime','close-owned']);expect(h.closed).toBe(1);
 });
 it('snapshots own input synchronously and rejects accessors without invoking them',async()=>{
  const getter=vi.fn(()=>hold);await withMediaPurposeRuntime(main() as never,env,'https://assets.example',async w=>{
   const x={holdId:hold,index:1};const result=w.run(x);x.index=8;await result;
   const bad={index:0};Object.defineProperty(bad,'holdId',{enumerable:true,get:getter});await expect(w.run(bad)).rejects.toThrow('media_purpose_input');
  });expect(h.run).toHaveBeenCalledTimes(1);expect(h.run).toHaveBeenCalledWith(hold,1);expect(getter).not.toHaveBeenCalled();
 });
 it('closes an already created owned session when Main admission fails',async()=>{
  h.mismatch=true;const action=vi.fn();await expect(withMediaPurposeRuntime(main() as never,env,'https://assets.example',action)).rejects.toThrow('target_mismatch');
  expect(action).not.toHaveBeenCalled();expect(h.events).not.toContain('read-registered');expect(h.closed).toBe(1);
 });
 it('rejects malformed registered scope before opening a runtime',async()=>{
  h.scope='bad corp';const action=vi.fn();await expect(withMediaPurposeRuntime(main() as never,env,'https://assets.example',action)).rejects.toThrow('media_purpose_scope');
  expect(action).not.toHaveBeenCalled();expect(h.events.some(v=>v.startsWith('create-runtime:'))).toBe(false);expect(h.closed).toBe(1);
 });
 it('closes runtime and owned session when action fails, and invalidates retained methods',async()=>{
  let retained:any;await expect(withMediaPurposeRuntime(main() as never,env,'https://assets.example',async w=>{retained=w;throw Error('action_failure');})).rejects.toThrow('action_failure');
  expect(h.events.slice(-2)).toEqual(['close-runtime','close-owned']);expect(h.closed).toBe(1);await expect(retained.run({holdId:hold,index:0})).rejects.toThrow('media_purpose_closed');expect(h.run).not.toHaveBeenCalled();
 });
 it('awaits detached runtime cleanup, surfaces its failure and still closes owned session',async()=>{
  let release!:()=>void,entered!:()=>void;const gate=new Promise<void>(r=>{release=r;}),started=new Promise<void>(r=>{entered=r;});
  h.run=vi.fn(async()=>{entered();await gate;return {kind:'hold',authorization:'HOLD'};});h.close=vi.fn(async()=>{h.events.push('close-start');await gate;h.events.push('close-end');throw Error('detached');});
  const pending=withMediaPurposeRuntime(main() as never,env,'https://assets.example',async w=>{void w.run({holdId:hold,index:0});await started;return 42;});
  await started;await Promise.resolve();expect(h.closed).toBe(0);release();await expect(pending).rejects.toThrow('media_purpose_cleanup_or_operation_failed');
  expect(h.events.indexOf('close-end')).toBeLessThan(h.events.indexOf('close-owned'));expect(h.closed).toBe(1);
 });
});
