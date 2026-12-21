import {sql} from 'drizzle-orm';
import {withTx,type Container} from '@/lib/di';
import {acquireAdminAuthorityWriteBarrier,assertAdminAuthoritySession,loadAdminAuthorityLiveActor,type AdminAuthorityActor} from '@/services/admin/AdminAuthorityWriteService';
import {acquireAdminAuthorityMenuLock} from '@/migrations/adminAuthorityOperation';
import {welcomeActorCredential} from './WelcomeActorCredential';
import {assertLockedWelcomeRecoveryCorp} from './WelcomeRecoveryScope';
import type {WelcomeAdminContext, WelcomeReadGuard} from './EnterpriseWechatWelcomeCrudGateway';

export type WelcomeReservationReference=Readonly<{version:1;requestId:string;fingerprint:string;operation:'create'|'update'|'delete';welcomeId:number;expectedRevision:number}>;
export type ServerWelcomeReservation=Readonly<Omit<WelcomeReservationReference,'version'> & {actorId:number;corpId:string;state:'reserved'|'committed'|'acknowledged'|'void'}>;
export type WelcomeReservationEnvelope=Readonly<{version:1;kind:'welcome-reservation';reservation:ServerWelcomeReservation|null;authorization:'HOLD'}>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash=/^[0-9a-f]{64}$/;
const invalid=():never=>{throw Error('welcome_reservation_invalid');};
function object(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const all=Reflect.ownKeys(v);if(all.length!==keys.length||all.some(k=>typeof k!=='string'||!keys.includes(k)))return invalid();const out:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return invalid();out[k]=d.value;}return out;}
function number(v:unknown,min:number):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=2147483647;}
function reference(input:unknown):WelcomeReservationReference {const x=object(input,['version','requestId','fingerprint','operation','welcomeId','expectedRevision']);if(x.version!==1||typeof x.requestId!=='string'||!uuid.test(x.requestId)||typeof x.fingerprint!=='string'||!hash.test(x.fingerprint)||!['create','update','delete'].includes(x.operation as string))return invalid();if(x.operation==='create'?(x.welcomeId!==0||x.expectedRevision!==0):(!number(x.welcomeId,1)||!number(x.expectedRevision,1)||x.expectedRevision===2147483647))return invalid();return Object.freeze(x) as unknown as WelcomeReservationReference;}
function actor(c:WelcomeAdminContext):AdminAuthorityActor{const value=Object.freeze({id:c.get('adminId') as number,authVersion:c.get('socketAuthVersion') as string,expiresAt:c.get('socketTokenExp') as number});assertAdminAuthoritySession(value);return value;}
function corp(value:unknown):string{if(typeof value!=='string'||!/^[A-Za-z0-9_-]{1,18}$/.test(value))return invalid();return value;}
function decode(rows:unknown,actorId:number,corpId:string):WelcomeReservationEnvelope{
 if(!Array.isArray(rows)||rows.length!==1)return invalid();const d=Object.getOwnPropertyDescriptor(rows,'0');if(!d||!('value'in d))return invalid();const row=object(d.value,['evidence']),e=object(row.evidence,['version','kind','reservation','authorization']);
 if(e.version!==1||e.kind!=='welcome-reservation'||e.authorization!=='HOLD')return invalid();let reservation:ServerWelcomeReservation|null=null;
 if(e.reservation!==null){const x=object(e.reservation,['requestId','fingerprint','operation','welcomeId','expectedRevision','actorId','corpId','state']);const r=reference({version:1,requestId:x.requestId,fingerprint:x.fingerprint,operation:x.operation,welcomeId:x.welcomeId,expectedRevision:x.expectedRevision});if(x.actorId!==actorId||x.corpId!==corpId||!['reserved','committed','acknowledged','void'].includes(x.state as string))return invalid();reservation=Object.freeze({requestId:r.requestId,fingerprint:r.fingerprint,operation:r.operation,welcomeId:r.welcomeId,expectedRevision:r.expectedRevision,actorId,corpId,state:x.state as ServerWelcomeReservation['state']});}
 return Object.freeze({version:1,kind:'welcome-reservation',reservation,authorization:'HOLD'});
}
async function live(tx:Parameters<typeof acquireAdminAuthorityWriteBarrier>[0],a:AdminAuthorityActor):Promise<void>{const row=await loadAdminAuthorityLiveActor(tx,a,'enterprise_wechat.manage');if(row.id!==a.id)return invalid();}
async function transaction(c:WelcomeAdminContext,container:Container,corpId:string,query:(tx:Parameters<typeof acquireAdminAuthorityWriteBarrier>[0],a:AdminAuthorityActor)=>Promise<unknown>,validate:(result:WelcomeReservationEnvelope)=>void):Promise<WelcomeReservationEnvelope>{const scope=corp(corpId),a=actor(c);return withTx(container,async tx=>{await acquireAdminAuthorityWriteBarrier(tx);await tx.execute(sql`SET LOCAL lock_timeout='1s'`);await acquireAdminAuthorityMenuLock(tx);await live(tx,a);await assertLockedWelcomeRecoveryCorp(tx,scope);const result=decode(await query(tx,a),a.id,scope);validate(result);await live(tx,a);assertAdminAuthoritySession(a);return result;});}
/** All identity and credential values come from the server session and corp observation; a reservation is not authorization to send. */
export async function discoverWelcomeReservation(c:WelcomeAdminContext,container:Container,corpId:string,guard?:WelcomeReadGuard):Promise<WelcomeReservationEnvelope>{
 const scope=corp(corpId);
 return transaction(c,container,scope,async(tx,a)=>{
  if (guard) await guard(tx,a);
  const rows=await tx.execute(sql`SELECT public.wcb_welcome_discover_v227(${scope}::text,${a.id}::integer) AS evidence`);
  if (guard) await guard(tx,a);
  return rows;
 },result=>{const r=result.reservation;if(r&&r.state!=='reserved'&&r.state!=='committed')invalid();});
}
export async function reserveWelcomeRequest(c:WelcomeAdminContext,container:Container,corpId:string,input:unknown):Promise<WelcomeReservationEnvelope>{const scope=corp(corpId),r=reference(input),a=actor(c),text=JSON.stringify(r),credential=await welcomeActorCredential(a);return transaction(c,container,scope,(tx,current)=>{if(current.id!==a.id||current.authVersion!==a.authVersion||current.expiresAt!==a.expiresAt)return invalid();return tx.execute(sql`SELECT public.wcb_welcome_reserve_v227(${scope}::text,${a.id}::integer,${credential}::text,${text}::text) AS evidence`);},result=>{const x=result.reservation;if(!x)return invalid();if(x.requestId===r.requestId){if(x.fingerprint!==r.fingerprint||x.operation!==r.operation||x.welcomeId!==r.welcomeId||x.expectedRevision!==r.expectedRevision)invalid();}else if(x.state!=='reserved'&&x.state!=='committed')invalid();});}
export async function settleWelcomeReservation(c:WelcomeAdminContext,container:Container,corpId:string,input:unknown,action:'ack'|'void'):Promise<WelcomeReservationEnvelope>{const scope=corp(corpId),ref=reference(input);if(action!=='ack'&&action!=='void')return invalid();const a=actor(c),text=JSON.stringify(ref),credential=await welcomeActorCredential(a);return transaction(c,container,scope,(tx,current)=>{if(current.id!==a.id||current.authVersion!==a.authVersion||current.expiresAt!==a.expiresAt)return invalid();return tx.execute(sql`SELECT public.wcb_welcome_settle_v227(${scope}::text,${a.id}::integer,${credential}::text,${text}::text,${action}::text) AS evidence`);},result=>{const r=result.reservation;if(!r||r.requestId!==ref.requestId||r.fingerprint!==ref.fingerprint||r.operation!==ref.operation||r.welcomeId!==ref.welcomeId||r.expectedRevision!==ref.expectedRevision||r.state!==(action==='ack'?'acknowledged':'void'))invalid();});}
