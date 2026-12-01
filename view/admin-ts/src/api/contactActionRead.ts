import axios, { type AxiosInstance } from 'axios';
import { clearAuth, getToken } from '@/utils/auth';
import type { ContactActionRow, ContactActionStatus, ContactActionType, ContactActionDecision } from './enterpriseWechat';

type Identity = Readonly<{actorId: number; corpId: string; scopeKey: string}>;
export type ActionContext = Readonly<Identity & {actionId:number;actionKey:string;actionVersion:number;actionType:ContactActionType;status:ContactActionStatus;attemptCount:number;dispatchCount:number;updateTime:number;leaseVersion:number|null;candidateOperations:readonly ContactActionDecision['operation'][];observedStateHash:string}>;
export type ActionList = Readonly<Identity & {list:readonly ContactActionRow[];count:number;page:number;limit:number}>;
const types = ['WELCOME_SEND','AUTO_TAG','CLIENT_UID_LINK'] as const;
const statuses = ['PENDING','ENQUEUING','ENQUEUED','PROCESSING','RETRYABLE','SUCCEEDED','SKIPPED','EXPIRED','UNKNOWN','DEAD','CLOSED'] as const;
const bad = ():never => { throw new Error('contact_action_read_unavailable'); };
function obj(x:unknown, keys:readonly string[]):Record<string,unknown> {
  if (!x || typeof x !== 'object' || Array.isArray(x) || ![Object.prototype,null].includes(Object.getPrototypeOf(x))) return bad();
  const d=Object.getOwnPropertyDescriptors(x);
  if (Object.getOwnPropertySymbols(x).length || Object.keys(d).length!==keys.length || keys.some(k=>!Object.hasOwn(d,k)) || Object.values(d).some(v=>!v.enumerable || !('value' in v))) return bad();
  return Object.fromEntries(Object.entries(d).map(([k,v])=>[k,v.value]));
}
function int(x:unknown,min=0,max=2147483647):x is number {return typeof x==='number' && Number.isSafeInteger(x) && x>=min && x<=max;}
function identity(x:Record<string,unknown>):Identity {
  if (!int(x.actorId,1) || typeof x.corpId!=='string' || !/^[A-Za-z0-9_-]{1,18}$/.test(x.corpId) || typeof x.scopeKey!=='string' || !/^[0-9a-f]{64}$/.test(x.scopeKey) || x.readOnly!==true || x.authorization!=='HOLD') return bad();
  return Object.freeze({actorId:x.actorId,corpId:x.corpId,scopeKey:x.scopeKey});
}
function envelope(value:unknown):unknown { const o=obj(value,['status','msg','data']); if(o.status!==200 || typeof o.msg!=='string') return bad(); return o.data; }
const has=<T extends string>(a:readonly T[],x:unknown):x is T=>typeof x==='string' && (a as readonly string[]).includes(x);
function rows(x:unknown,limit:number):readonly ContactActionRow[] {
 if(!Array.isArray(x)||Object.getPrototypeOf(x)!==Array.prototype||Reflect.ownKeys(x).length!==x.length+1||x.length>limit) return bad(); const out:ContactActionRow[]=[];const ids=new Set<number>();
 for(let i=0;i<x.length;i++) {const d=Object.getOwnPropertyDescriptor(x,String(i));if(!d || !('value' in d)) return bad();
 const a=obj(d.value,['id','actionType','status','attemptCount','dispatchCount','deadlineTime','lastErrorCode','providerCode','processedTime','updateTime']);
 if(!int(a.id,1)||ids.has(a.id)||!has(types,a.actionType)||!has(statuses,a.status)||!int(a.attemptCount)||!int(a.dispatchCount)||!int(a.deadlineTime,0,Number.MAX_SAFE_INTEGER)||typeof a.lastErrorCode!=='string'||!(a.providerCode===null||int(a.providerCode,-2147483648))||!int(a.processedTime,0,Number.MAX_SAFE_INTEGER)||!int(a.updateTime,0,Number.MAX_SAFE_INTEGER))return bad();
 ids.add(a.id);out.push(Object.freeze({id:a.id,action_type:a.actionType,status:a.status,attempt_count:a.attemptCount,dispatch_count:a.dispatchCount,deadline_time:a.deadlineTime,last_error_code:a.lastErrorCode,provider_code:a.providerCode,processed_time:a.processedTime,update_time:a.updateTime})); }
 return Object.freeze(out);
}
/** Observation only. The backend reauthenticates and rederives scope for each request. */
export function createContactActionReader(generation:()=>number, client:Pick<AxiosInstance,'request'>=axios.create({baseURL:'/adminapi',timeout:30000}), tokenSource:()=>string|null=getToken, expired:()=>void=()=>{clearAuth();window.dispatchEvent(new Event('admin-auth-expired'));}) {
 let sequence=0;
 const invalidate=()=>{sequence++;};
 async function request(path:string, headers:Record<string,string>,current:()=>boolean):Promise<unknown>{
  const epoch=generation(), token=tokenSource(), ticket=sequence;
  const check=()=>{if(!token||!current()||epoch!==generation()||ticket!==sequence||tokenSource()!==token) bad();};check();
  try {const r=await client.request({method:'GET',url:path,headers:{...headers,'Authori-zation':`Bearer ${token}`}});
    if((r.status===401||[410000,410001,410002].includes(r.data?.status)) && current() && epoch===generation()&&ticket===sequence&&tokenSource()===token) expired();
    check();if(r.status!==200)return bad();return envelope(r.data);
  } catch(e) {if(axios.isAxiosError(e)&&e.response&&(e.response.status===401||[410000,410001,410002].includes(e.response.data?.status))&&current()&&epoch===generation()&&ticket===sequence&&tokenSource()===token) expired();return bad();}
 }
 async function list(query:Readonly<{page:number;limit:number;status:ContactActionStatus|'';actionType:ContactActionType|''}>,current:()=>boolean):Promise<ActionList>{
  const q=obj(query,['page','limit','status','actionType']);if(!int(q.page,1,100000)||!int(q.limit,1,100)||!(q.status===''||has(statuses,q.status))||!(q.actionType===''||has(types,q.actionType)))return bad();
  const p=new URLSearchParams({page:String(q.page),limit:String(q.limit)});if(q.status)p.set('status',q.status as string);if(q.actionType)p.set('action_type',q.actionType as string);
  const o=obj(await request(`/work/contact_action/scoped-list?${p}`,{},current),['version','kind','actorId','corpId','scopeKey','readOnly','authorization','list','count','page','limit']);
  const id=identity(o);if(o.version!==1||o.kind!=='action-list'||!int(o.count,0,Number.MAX_SAFE_INTEGER)||o.page!==q.page||o.limit!==q.limit)return bad();
  const result=rows(o.list,q.limit); const remaining=BigInt(o.count)-(BigInt(q.page)-1n)*BigInt(q.limit); const expected=remaining<=0n?0:remaining<BigInt(q.limit)?Number(remaining):q.limit;
  if(result.length!==expected||result.some(r=>(q.status!==''&&r.status!==q.status)||(q.actionType!==''&&r.action_type!==q.actionType)))return bad();
  return Object.freeze({...id,list:result,count:o.count,page:q.page,limit:q.limit});
 }
 async function context(id:number,scope:Identity,current:()=>boolean):Promise<ActionContext>{
  if(!int(id,1)||!int(scope.actorId,1)||!scope.corpId||!/^[0-9a-f]{64}$/.test(scope.scopeKey))return bad();
  const a=obj(await request(`/work/contact_action/${id}/decision-context`,{'If-Contact-Action-Context':`"${scope.scopeKey}"`},current),['version','kind','actorId','corpId','scopeKey','readOnly','authorization','actionId','actionKey','actionVersion','actionType','status','attemptCount','dispatchCount','updateTime','leaseVersion','candidateOperations','observedStateHash']);
  const actual=identity(a);if(actual.actorId!==scope.actorId||actual.corpId!==scope.corpId||actual.scopeKey!==scope.scopeKey||a.version!==1||a.kind!=='action-context'||a.actionId!==id||(typeof a.actionKey!=='string'||!/^[0-9a-f]{64}$/.test(a.actionKey))||!int(a.actionVersion,1)||!has(types,a.actionType)||!has(statuses,a.status)||!int(a.attemptCount)||!int(a.dispatchCount)||!int(a.updateTime,0,Number.MAX_SAFE_INTEGER)||!(a.leaseVersion===null||int(a.leaseVersion,1))||typeof a.observedStateHash!=='string'||!/^[0-9a-f]{64}$/.test(a.observedStateHash)||!Array.isArray(a.candidateOperations))return bad();
  const expected:ContactActionDecision['operation'][]=a.status==='UNKNOWN'?['CONFIRM_SUCCEEDED',...(a.actionType==='WELCOME_SEND'?[]:['RETRY_WITH_RISK'] as const),'CLOSE']:a.status==='DEAD'?[...(a.actionType==='WELCOME_SEND'?[]:['RETRY_WITH_RISK'] as const),'CLOSE']:[];
  if(Object.getPrototypeOf(a.candidateOperations)!==Array.prototype||Reflect.ownKeys(a.candidateOperations).length!==expected.length+1||a.candidateOperations.length!==expected.length)return bad();
  for(let i=0;i<expected.length;i++){const d=Object.getOwnPropertyDescriptor(a.candidateOperations,String(i));if(!d||!d.enumerable||!('value' in d)||d.value!==expected[i])return bad();}
  return Object.freeze({...actual,actionId:id,actionKey:a.actionKey,actionVersion:a.actionVersion,actionType:a.actionType,status:a.status,attemptCount:a.attemptCount,dispatchCount:a.dispatchCount,updateTime:a.updateTime,leaseVersion:a.leaseVersion,candidateOperations:Object.freeze(expected),observedStateHash:a.observedStateHash});
 }
 return Object.freeze({list,context,invalidate});
}
