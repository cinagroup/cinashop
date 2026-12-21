import {sql} from 'drizzle-orm';
// Additional route-specific checks never replace the gateway's original live permission.
export type WelcomeReadGuard = (tx: import('@/lib/di').DbClient, actor: AdminAuthorityActor) => Promise<void>;
import {assertLockedWelcomeConfiguration, isWelcomeConfigObservation, prepareObservedFilter, type TrustedCompatibilityFilter, type WelcomeConfigObservation} from './WelcomeTrustedAssembly';
import {welcomeActorCredential} from './WelcomeActorCredential';
import {withTx,type Container} from '@/lib/di';
import {acquireAdminAuthorityWriteBarrier,assertAdminAuthoritySession,loadAdminAuthorityLiveActor,type AdminAuthorityActor} from '@/services/admin/AdminAuthorityWriteService';
import {acquireAdminAuthorityMenuLock} from '@/migrations/adminAuthorityOperation';
import {snapshotWelcomeWriteBody,type JSONValue} from './WelcomeWriteContract';

export interface WelcomeAdminContext {get(key:'adminId'|'socketAuthVersion'|'socketTokenExp'):unknown}
export type WelcomeOperation='create'|'update'|'delete';
export interface WelcomeWriteReceipt {readonly version:1;readonly kind:'written'|'replayed';readonly operation:WelcomeOperation;readonly requestId:string;readonly welcomeId:number;readonly revision:number;readonly ownerDigest:string;readonly authorization:'HOLD'}
export interface WelcomeStoredBody {readonly type:number;readonly content:string|null;readonly attachments:JSONValue;readonly userids:readonly string[];readonly sort:number}
export interface WelcomeDetail {readonly version:1;readonly kind:'welcome';readonly welcomeId:number;readonly revision:number;readonly ownerDigest:string;readonly data:WelcomeStoredBody;readonly authorization:'HOLD'}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const digest=/^[0-9a-f]{64}$/u;
const invalid=():never=>{throw Error('welcome_crud_invalid');};
function integer(v:unknown,min:number):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=2147483647;}
function own(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o:Record<string,unknown>=Object.create(null);for(const k of Reflect.ownKeys(v)){if(typeof k!=='string')return invalid();const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return invalid();o[k]=d.value;}return o;}
function exact(v:unknown,keys:readonly string[]):Record<string,unknown>{const o=own(v);if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return invalid();return o;}
function evidence(v:unknown):unknown{if(!Array.isArray(v)||v.length!==1)return invalid();const d=Object.getOwnPropertyDescriptor(v,'0');if(!d||!('value'in d))return invalid();return exact(d.value,['evidence']).evidence;}
function copyJSON(input:unknown):JSONValue{const active=new WeakSet<object>();function copy(x:unknown):JSONValue{if(x===null||typeof x==='string'||typeof x==='boolean')return x;if(typeof x==='number'){if(!Number.isFinite(x))return invalid();return x;}if(!x||typeof x!=='object'||active.has(x))return invalid();active.add(x);let out:JSONValue;if(Array.isArray(x)){if(Object.getPrototypeOf(x)!==Array.prototype||Reflect.ownKeys(x).length!==x.length+1)return invalid();const a:JSONValue[]=[];for(let i=0;i<x.length;i++){const d=Object.getOwnPropertyDescriptor(x,String(i));if(!d||!d.enumerable||!('value'in d))return invalid();a.push(copy(d.value));}out=a;}else{const o=own(x),a:{[key:string]:JSONValue}=Object.create(null);for(const k of Object.keys(o))a[k]=copy(o[k]);out=a;}active.delete(x);return out;}return copy(input);}
function identity(c:WelcomeAdminContext,scope:WelcomeConfigObservation):{actor:AdminAuthorityActor;corpId:string}{if(!isWelcomeConfigObservation(scope))return invalid();const corpId=scope.corpId;if(typeof corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(corpId))return invalid();const actor=Object.freeze({id:c.get('adminId') as number,authVersion:c.get('socketAuthVersion') as string,expiresAt:c.get('socketTokenExp') as number});assertAdminAuthoritySession(actor);return {actor,corpId};}
async function live(tx:Parameters<typeof acquireAdminAuthorityWriteBarrier>[0],actor:AdminAuthorityActor,permission:string):Promise<void>{const a=await loadAdminAuthorityLiveActor(tx,actor,permission);if(a.id!==actor.id)return invalid();}
/** Commands originate in the authenticated HTTP adapter. A stable validated
 * Idempotency-Key identifies a request; it is never an authentication claim. SQL does not independently authenticate actor/corp. No media
 * approval, upload authority, automatic retry or historical row adoption here. */
export async function writeWelcome(c:WelcomeAdminContext,container:Container,scope:WelcomeConfigObservation,command:unknown,engine:TrustedCompatibilityFilter):Promise<WelcomeWriteReceipt>{
 const raw=own(command),operation=raw.operation;
 if(!['create','update','delete'].includes(operation as string))return invalid();
 const keys=operation==='delete'?['operation','requestId','welcomeId','expectedRevision','wireText']:['operation','requestId','welcomeId','expectedRevision','body','wireText'];
 if(Object.keys(raw).length!==keys.length||keys.some(k=>!Object.hasOwn(raw,k))||typeof raw.requestId!=='string'||!uuid.test(raw.requestId))return invalid();
 const {requestId,welcomeId,expectedRevision,wireText}=raw;if(typeof wireText!=='string')return invalid();
 if(operation==='create'){if(welcomeId!==0||expectedRevision!==0)return invalid();}
 else if(!integer(welcomeId,1)||!integer(expectedRevision,1)||expectedRevision===2147483647)return invalid();
 const {actor,corpId}=identity(c,scope);
 // Capture untrusted input before yielding. Run the PHP filter only after the
 // session, capability and locked configuration have been checked.
 const normalize = operation === 'delete' ? null : snapshotWelcomeWriteBody(raw.body);
 const credential=await welcomeActorCredential(actor);
 return withTx(container,async tx=>{
  await acquireAdminAuthorityWriteBarrier(tx);
  // The actual authority barrier sets 2s. Tighten it for the fixed RPC profile.
  await tx.execute(sql`SET LOCAL lock_timeout='1s'`);await acquireAdminAuthorityMenuLock(tx);await live(tx,actor,'enterprise_wechat.manage');
  await assertLockedWelcomeConfiguration(tx,scope);
  const data = normalize ? normalize(prepareObservedFilter(scope,engine)) : null;
  const commandText = JSON.stringify({version:1,operation,requestId,corpId,actorId:actor.id,welcomeId,expectedRevision,data});
  const r=exact(evidence(await tx.execute(sql`SELECT public.wcb_welcome_write_v227(${commandText}::text,${wireText}::text,${credential}::text) AS evidence`)),['version','kind','operation','requestId','welcomeId','revision','ownerDigest','authorization']);
  if(r.version!==1||!['written','replayed'].includes(r.kind as string)||r.operation!==operation||r.requestId!==requestId||!integer(r.welcomeId,1)||(operation!=='create'&&r.welcomeId!==welcomeId)||r.revision!==(operation==='create'?1:(expectedRevision as number)+1)||typeof r.ownerDigest!=='string'||!digest.test(r.ownerDigest)||r.authorization!=='HOLD')return invalid();
  await live(tx,actor,'enterprise_wechat.manage');assertAdminAuthoritySession(actor);
  return Object.freeze(r) as unknown as WelcomeWriteReceipt;
 });
}
/** Return decoded stored JSON without applying today's PHP filter again. The
 * detail RPC validates existing ownership/digest; its history is not a permit. JSONB/driver decoding is not raw-byte or arbitrary-numeric preservation. */
export async function readWelcome(c:WelcomeAdminContext,container:Container,scope:WelcomeConfigObservation,welcomeId:unknown,guard?:WelcomeReadGuard):Promise<WelcomeDetail>{
 if(!integer(welcomeId,1))return invalid();const {actor,corpId}=identity(c,scope);
 return withTx(container,async tx=>{
  await acquireAdminAuthorityWriteBarrier(tx);
  // The actual authority barrier sets 2s. Tighten it for the fixed RPC profile.
  await tx.execute(sql`SET LOCAL lock_timeout='1s'`);await acquireAdminAuthorityMenuLock(tx);await live(tx,actor,'enterprise_wechat.view');
  if (guard) await guard(tx,actor);
  await assertLockedWelcomeConfiguration(tx,scope);
  const r=exact(evidence(await tx.execute(sql`SELECT public.wcb_welcome_read_v220(${welcomeId}::integer,${corpId}::text) AS evidence`)),['version','kind','welcomeId','revision','ownerDigest','data','authorization']);
  if(r.version!==1||r.kind!=='welcome'||r.welcomeId!==welcomeId||!integer(r.revision,1)||typeof r.ownerDigest!=='string'||!digest.test(r.ownerDigest)||r.authorization!=='HOLD')return invalid();
  const safeResult=copyJSON(r) as unknown as Record<string,unknown>;
  const data=exact(safeResult.data,['type','content','attachments','userids','sort']);
  if(!integer(data.type,-32768)||data.type>32767||(data.content!==null&&typeof data.content!=='string')||!integer(data.sort,-2147483648)||!Array.isArray(data.userids)||data.userids.some(x=>typeof x!=='string'))return invalid();
  // The DB result is JSON. Copy it before the final await so a driver cannot
  // mutate returned arrays after validation. This copy does not rerun filters.
  const frozen=safeResult as unknown as WelcomeDetail;
  if (guard) await guard(tx,actor);
  await live(tx,actor,'enterprise_wechat.view');assertAdminAuthoritySession(actor);return frozen;
 });
}
