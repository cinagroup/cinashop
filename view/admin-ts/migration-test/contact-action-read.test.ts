import { describe, expect, it, vi } from 'vitest';
import { createContactActionReader } from '../src/api/contactActionRead';
const scope='a'.repeat(64), key='b'.repeat(64), hash='c'.repeat(64);
const common={version:1,actorId:12,corpId:'corp1',scopeKey:scope,readOnly:true,authorization:'HOLD'};
const list={...common,kind:'action-list',list:[{id:5,actionType:'WELCOME_SEND',status:'UNKNOWN',attemptCount:1,dispatchCount:1,deadlineTime:10,lastErrorCode:'',providerCode:null,processedTime:5,updateTime:6}],count:1,page:1,limit:20};
const context={...common,kind:'action-context',actionId:5,actionKey:key,actionVersion:1,actionType:'WELCOME_SEND',status:'UNKNOWN',attemptCount:1,dispatchCount:1,updateTime:6,leaseVersion:null,observedStateHash:hash,candidateOperations:['CONFIRM_SUCCEEDED','CLOSE']};
const response=(data:unknown)=>({status:200,data:{status:200,msg:'ok',data},headers:{}});
describe('contact action scoped observations',()=>{
 it('uses only the fixed GET paths and binds context to the observed server scope',async()=>{
  const request=vi.fn().mockResolvedValueOnce(response(list)).mockResolvedValueOnce(response(context));
  const reader=createContactActionReader(()=>0,{request} as never,()=> 'token',vi.fn());
  const data=await reader.list({page:1,limit:20,status:'',actionType:''},()=>true);
  expect(data.list[0]?.id).toBe(5);
  const detail=await reader.context(5,data,()=>true);
  expect(detail.actionVersion).toBe(1);
  expect(detail.candidateOperations).toEqual(['CONFIRM_SUCCEEDED','CLOSE']);
  expect(request.mock.calls[0]?.[0]).toMatchObject({method:'GET',url:'/work/contact_action/scoped-list?page=1&limit=20'});
  expect(request.mock.calls[1]?.[0].headers['If-Contact-Action-Context']).toBe(`"${scope}"`);
 });
 it('rejects scope drift, untrusted write claims and welcome retry',async()=>{
  for(const patch of [{corpId:'other'},{readOnly:false},{candidateOperations:['RETRY_WITH_RISK']},{observedStateHash:'bad'},{actionVersion:null},{actionVersion:0},{actionVersion:2147483648}]){
   const request=vi.fn().mockResolvedValue(response({...context,...patch}));
   const reader=createContactActionReader(()=>0,{request} as never,()=> 'token',vi.fn());
   await expect(reader.context(5,{actorId:12,corpId:'corp1',scopeKey:scope},()=>true)).rejects.toThrow();
  }
 });
 it('rejects inconsistent counts, filters and accessor operations',async()=>{
  for(const data of [{...list,count:2},{...list,list:[{...list.list[0],status:'DEAD'}]}]){
   const request=vi.fn().mockResolvedValue(response(data));
   const reader=createContactActionReader(()=>0,{request} as never,()=> 'token',vi.fn());
   await expect(reader.list({page:1,limit:20,status:'UNKNOWN',actionType:''},()=>true)).rejects.toThrow();
  }
  let invoked=false;const operations=['CONFIRM_SUCCEEDED','CLOSE'];
  Object.defineProperty(operations,'0',{get(){invoked=true;return 'CONFIRM_SUCCEEDED';},enumerable:true});
  const reader=createContactActionReader(()=>0,{request:vi.fn().mockResolvedValue(response({...context,candidateOperations:operations}))} as never,()=> 'token',vi.fn());
  await expect(reader.context(5,{actorId:12,corpId:'corp1',scopeKey:scope},()=>true)).rejects.toThrow();
  expect(invoked).toBe(false);
 });
 it('does not publish a late response after session or page invalidation',async()=>{
  let resolve!:(v:unknown)=>void;let epoch=0;let current=true;
  const request=vi.fn().mockReturnValue(new Promise(r=>{resolve=r;}));
  const reader=createContactActionReader(()=>epoch,{request} as never,()=> 'token',vi.fn());
  const pending=reader.list({page:1,limit:20,status:'',actionType:''},()=>current);
  epoch++;current=false;reader.invalidate();resolve(response(list));
  await expect(pending).rejects.toThrow();
 });
 it('checks liveness before any request and never exposes axios errors or token',async()=>{
  const request=vi.fn();const reader=createContactActionReader(()=>0,{request} as never,()=> 'secret',vi.fn());
  await expect(reader.list({page:1,limit:20,status:'',actionType:''},()=>false)).rejects.toThrow('contact_action_read_unavailable');
  expect(request).not.toHaveBeenCalled();
 });
});
