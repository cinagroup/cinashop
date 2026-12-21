import {sql} from 'drizzle-orm';
import {withTx,type Container} from '@/lib/di';
import {acquireAdminAuthorityWriteBarrier,assertAdminAuthoritySession,loadAdminAuthorityLiveActor} from '@/services/admin/AdminAuthorityWriteService';
import {acquireAdminAuthorityMenuLock} from '@/migrations/adminAuthorityOperation';
import {assertLockedWelcomeConfiguration,isWelcomeConfigObservation,prepareObservedFilter,type TrustedCompatibilityFilter,type WelcomeConfigObservation} from './WelcomeTrustedAssembly';
import type {WelcomeAdminContext, WelcomeReadGuard} from './EnterpriseWechatWelcomeCrudGateway';
export type WelcomePaginationPolicy=Readonly<{limitMax:number}>;
export type WelcomeListQuery=Readonly<{page:number;limit:number;userids:readonly string[];add_time:string}>;
export type WelcomeListItem=Readonly<{id:number;type:number;content:string|null;attachments:unknown;sort:number;create_time:number;update_time:number;delete_time:null;userList:readonly Readonly<{welcome_id:number;userid:string;member:Readonly<{userid:string;name:string}>|null}>[];revision:number;ownerDigest:string}>;
export type WelcomeListReceipt=Readonly<{version:1;kind:'welcome-list';list:readonly WelcomeListItem[];count:number;page:number;limit:number;authorization:'HOLD'}>;
const fail=():never=>{throw Error('welcome_list_invalid');};
const int=(x:unknown,min:number,max=2147483647):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
function own(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();const names=Reflect.ownKeys(v);if(names.length!==keys.length||names.some(k=>typeof k!=='string'||!keys.includes(k)))return fail();const o:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return fail();o[k]=d.value;}return o;}
function arr(v:unknown):unknown[]{if(!Array.isArray(v)||Object.getPrototypeOf(v)!==Array.prototype||Reflect.ownKeys(v).length!==v.length+1)return fail();const out:unknown[]=[];for(let i=0;i<v.length;i++){const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!d.enumerable||!('value'in d))return fail();out.push(d.value);}return out;}
function copy(v:unknown,active=new WeakSet<object>()):unknown{if(v===null||typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return v;if(!v||typeof v!=='object'||active.has(v))return fail();active.add(v);let out:unknown;if(Array.isArray(v))out=Object.freeze(arr(v).map(x=>copy(x,active)));else{const ks=Reflect.ownKeys(v);if(ks.some(k=>typeof k!=='string'))return fail();const o=own(v,ks as string[]),n:Record<string,unknown>=Object.create(null);for(const k of Object.keys(o))n[k]=copy(o[k],active);out=Object.freeze(n);}active.delete(v);return out;}
function decode(raw:unknown,page:number,limit:number):WelcomeListReceipt{const r=own(copy(raw),['version','kind','list','count','page','limit','authorization']);if(r.version!==1||r.kind!=='welcome-list'||r.authorization!=='HOLD'||r.page!==page||r.limit!==limit||!int(r.count,0,Number.MAX_SAFE_INTEGER))return fail();const list=arr(r.list).map(x=>{const o=own(x,['id','type','content','attachments','sort','create_time','update_time','delete_time','userList','revision','ownerDigest']);if(!int(o.id,1)||!int(o.type,-32768,32767)||!(o.content===null||typeof o.content==='string')||!int(o.sort,-2147483648)||!int(o.create_time,-2147483648)||!int(o.update_time,-2147483648)||o.delete_time!==null||!int(o.revision,1)||typeof o.ownerDigest!=='string'||!/^[0-9a-f]{64}$/.test(o.ownerDigest))return fail();const userList=arr(o.userList).map(v=>{const a=own(v,['welcome_id','userid','member']);if(a.welcome_id!==o.id||typeof a.userid!=='string')return fail();if(a.member!==null){const m=own(a.member,['userid','name']);if(m.userid!==a.userid||typeof m.name!=='string')return fail();}return a;});return Object.freeze({...o,userList:Object.freeze(userList)}) as unknown as WelcomeListItem;});const count=r.count as number;const offset=page>0&&limit>0?BigInt(page-1)*BigInt(limit):0n;const remaining=offset>=BigInt(count)?0:count-Number(offset);const expected=limit>0?Math.min(limit,remaining):remaining;if(list.length!==expected||new Set(list.map(x=>x.id)).size!==list.length)return fail();return Object.freeze({version:1,kind:'welcome-list',list:Object.freeze(list),count,page,limit,authorization:'HOLD'});}
/** Context is an observed fixed server scope, not proof of authority. The actor
 * and both live checks follow the existing welcome detail gateway. */
export async function listWelcome(c:WelcomeAdminContext,container:Container,scope:WelcomeConfigObservation,query:WelcomeListQuery,engine:TrustedCompatibilityFilter,pagination:WelcomePaginationPolicy,guard?:WelcomeReadGuard):Promise<WelcomeListReceipt>{
 if(!isWelcomeConfigObservation(scope))return fail();const policy=own(pagination,['limitMax']);if(!int(policy.limitMax,1))return fail();const q=own(query,['page','limit','userids','add_time']);if(!int(q.page,0)||!int(q.limit,0)||typeof q.add_time!=='string')return fail();const rawUsers = arr(q.userids).map(x => typeof x === 'string' ? x : fail());
 const rawTime = q.add_time, corp = scope.corpId, page = q.page;
 const limit = q.limit === 0 ? 0 : Math.min(q.limit, policy.limitMax);
 const actor=Object.freeze({id:c.get('adminId') as number,authVersion:c.get('socketAuthVersion') as string,expiresAt:c.get('socketTokenExp') as number});assertAdminAuthoritySession(actor);
 return withTx(container,async tx=>{
  await acquireAdminAuthorityWriteBarrier(tx);
  await tx.execute(sql`SET LOCAL lock_timeout='1s'`);
  await acquireAdminAuthorityMenuLock(tx);
  const first=await loadAdminAuthorityLiveActor(tx,actor,'enterprise_wechat.view');
  if(first.id!==actor.id)return fail();
  if (guard) await guard(tx,actor);
  await assertLockedWelcomeConfiguration(tx,scope);
  const filter = prepareObservedFilter(scope,engine);
  const text = JSON.stringify(rawUsers.map(user => filter.filterString(user)));
  const addTime = filter.filterString(rawTime);
  const rows=await tx.execute(sql`SELECT public.wcb_welcome_list_v224(${corp}::text,${page}::integer,${limit}::integer,${text}::jsonb,${addTime}::text) AS evidence`);if(!Array.isArray(rows)||rows.length!==1)return fail();const d=Object.getOwnPropertyDescriptor(rows,'0');if(!d||!('value'in d))return fail();const r=decode(own(d.value,['evidence']).evidence,page,limit);
  if (guard) await guard(tx,actor);
  const last=await loadAdminAuthorityLiveActor(tx,actor,'enterprise_wechat.view');if(last.id!==actor.id)return fail();assertAdminAuthoritySession(actor);return r;});
}
