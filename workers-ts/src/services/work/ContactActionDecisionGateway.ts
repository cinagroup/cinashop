import {createHash} from 'node:crypto';
import {sql} from 'drizzle-orm';
import {withTx,type Container} from '@/lib/di';
import {acquireAdminAuthorityWriteBarrier,assertAdminAuthoritySession,loadAdminAuthorityLiveActor,type AdminAuthorityActor} from '@/services/admin/AdminAuthorityWriteService';
import {acquireAdminAuthorityMenuLock} from '@/migrations/adminAuthorityOperation';
import {observeContactActionScope,type ActionReadScope,type ActionReadGuard} from './ContactActionReadGateway';
import {readActionPending,readActionDecisionReceipt,matchesOriginalActionWire,type ActionPending,type ActionDecisionReceipt} from './ContactActionIntentProtocol';
import {captureActionDecisionBody} from './ContactActionDecisionContract';
import type {WelcomeAdminContext} from './EnterpriseWechatWelcomeCrudGateway';

/** Candidate only: identity comes from the trusted HTTP gateway; no route is registered here. */
export type ActionReference=Readonly<Omit<ActionPending,'ownerNonce'>>;
export type ActionReservation=Readonly<ActionReference & {state:'reserved'|'committed'|'acknowledged'|'void'}>;
export type ActionReservationEnvelope=Readonly<{version:1;kind:'action-reservation';reservation:ActionReservation|null;authorization:'HOLD'}>;
export type ActionOutcome=Readonly<{version:1;kind:'action-outcome';requestId:string;fingerprint:string;receipt:ActionDecisionReceipt|null;authorization:'HOLD'}>;
const bad=():never=>{throw Error('contact_action_gateway_invalid');};
const fields=['version','requestId','fingerprint','actionId','actionKey','actionType','actionVersion','observedStateHash','operation','fromStatus','actorId','corpId','scopeKey'] as const;
function exact(x:unknown,keys:readonly string[]):Record<string,unknown>{if(!x||typeof x!=='object'||Array.isArray(x)||![Object.prototype,null].includes(Object.getPrototypeOf(x)))return bad();const all=Reflect.ownKeys(x);if(all.length!==keys.length||all.some(k=>typeof k!=='string'||!keys.includes(k)))return bad();const out:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(x,k);if(!d||!d.enumerable||!('value'in d))return bad();out[k]=d.value;}return out;}
function ref(input:unknown):ActionReference{const x=exact(input,fields);const nonce=x.requestId==='ffffffff-ffff-4fff-8fff-ffffffffffff'?'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee':'ffffffff-ffff-4fff-8fff-ffffffffffff';const p=readActionPending({...x,ownerNonce:nonce});return Object.freeze({version:1,requestId:p.requestId,fingerprint:p.fingerprint,actionId:p.actionId,actionKey:p.actionKey,actionType:p.actionType,actionVersion:p.actionVersion,observedStateHash:p.observedStateHash,operation:p.operation,fromStatus:p.fromStatus,actorId:p.actorId,corpId:p.corpId,scopeKey:p.scopeKey});}
function pending(r:ActionReference):ActionPending {const nonce=r.requestId==='ffffffff-ffff-4fff-8fff-ffffffffffff'?'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee':'ffffffff-ffff-4fff-8fff-ffffffffffff';return readActionPending({...r,ownerNonce:nonce});}
function actor(c:WelcomeAdminContext):AdminAuthorityActor{const a=Object.freeze({id:c.get('adminId') as number,authVersion:c.get('socketAuthVersion') as string,expiresAt:c.get('socketTokenExp') as number});assertAdminAuthoritySession(a);return a;}
function credential(a:AdminAuthorityActor):string{if(!Number.isSafeInteger(a.id)||a.id<1||typeof a.authVersion!=='string'||!a.authVersion)return bad();return createHash('sha256').update(`contact-action-actor-credential:v1\0${a.id}\0${a.authVersion}`,'utf8').digest('hex');}
function evidence(rows:unknown):unknown{if(!Array.isArray(rows)||rows.length!==1)return bad();const d=Object.getOwnPropertyDescriptor(rows,'0');if(!d||!('value'in d))return bad();return exact(d.value,['evidence']).evidence;}
function sameScope(a:ActionReadScope,b:ActionReadScope):void{if(a.corpId!==b.corpId||a.scopeKey!==b.scopeKey)bad();}
async function live(tx:Parameters<typeof acquireAdminAuthorityWriteBarrier>[0],a:AdminAuthorityActor){const actor=await loadAdminAuthorityLiveActor(tx,a,'enterprise_wechat.manage');if(actor.id!==a.id)bad();return actor;}
async function transact<T>(a:AdminAuthorityActor,container:Container,r:ActionReference|null,strictScope:boolean,fn:(tx:Parameters<typeof acquireAdminAuthorityWriteBarrier>[0],scope:ActionReadScope)=>Promise<T>,guard?:ActionReadGuard):Promise<T>{
 const scope=await observeContactActionScope(container);if(r&&(r.actorId!==a.id||r.corpId!==scope.corpId||(strictScope&&r.scopeKey!==scope.scopeKey)))return bad();
 return withTx(container,async tx=>{await acquireAdminAuthorityWriteBarrier(tx);await tx.execute(sql`SET LOCAL lock_timeout='1s'`);await acquireAdminAuthorityMenuLock(tx);
  const before = await live(tx, a);
  if (guard) await guard(tx, a, before, scope);
  else sameScope(scope, await observeContactActionScope(container));
  const result = await fn(tx, scope);
  if (!guard) sameScope(scope, await observeContactActionScope(container));
  const after = await live(tx, a);
  if (guard) await guard(tx, a, after, scope);
  assertAdminAuthoritySession(a);
  return result;
 });
}
function reservation(rows:unknown,a:AdminAuthorityActor,scope:ActionReadScope):ActionReservationEnvelope{const x=exact(evidence(rows),['version','kind','reservation','authorization']);if(x.version!==1||x.kind!=='action-reservation'||x.authorization!=='HOLD')return bad();let r:ActionReservation|null=null;if(x.reservation!==null){const data=exact(x.reservation,[...fields,'state']);const state=data.state;if(!['reserved','committed','acknowledged','void'].includes(state as string))return bad();const source:Record<string,unknown>=Object.create(null);for(const k of fields)source[k]=data[k];const p=ref(source);if(p.actorId!==a.id||p.corpId!==scope.corpId)return bad();r=Object.freeze({...p,state:state as ActionReservation['state']});}return Object.freeze({version:1,kind:'action-reservation',reservation:r,authorization:'HOLD'});}
function equalRef(a:ActionReference,b:ActionReference):boolean{return fields.every(k=>a[k]===b[k]);}
export async function discoverActionReservation(c:WelcomeAdminContext,container:Container,guard?:ActionReadGuard):Promise<ActionReservationEnvelope>{const a=actor(c);return transact(a,container,null,false,async(tx,scope)=>{const result=reservation(await tx.execute(sql`SELECT public.wcb_action_discover_v231(${scope.corpId}::text,${a.id}::integer) AS evidence`),a,scope);if(result.reservation&&!['reserved','committed'].includes(result.reservation.state))return bad();return result;},guard);}
export async function reserveActionDecision(c:WelcomeAdminContext,container:Container,input:unknown):Promise<ActionReservationEnvelope>{const r=ref(input),a=actor(c),cr=credential(a),text=JSON.stringify(r);return transact(a,container,r,true,async(tx,scope)=>{const result=reservation(await tx.execute(sql`SELECT public.wcb_action_reserve_v231(${scope.corpId}::text,${a.id}::integer,${cr}::text,${text}::text) AS evidence`),a,scope);const x=result.reservation;if(!x)return bad();if(x.requestId===r.requestId){if(!equalRef(r,x))return bad();}else if(!['reserved','committed'].includes(x.state))return bad();return result;});}
export async function settleActionReservation(c:WelcomeAdminContext,container:Container,input:unknown,action:'ack'|'void'):Promise<ActionReservationEnvelope>{const r=ref(input),a=actor(c);if(action!=='ack'&&action!=='void')return bad();const cr=credential(a),text=JSON.stringify(r);return transact(a,container,r,false,async(tx,scope)=>{const result=reservation(await tx.execute(sql`SELECT public.wcb_action_settle_v231(${scope.corpId}::text,${a.id}::integer,${cr}::text,${text}::text,${action}::text) AS evidence`),a,scope);if(!result.reservation||!equalRef(r,result.reservation)||result.reservation.state!==(action==='ack'?'acknowledged':'void'))return bad();return result;});}

/** Derive exact wire and normalized body before the first await. SQL first checks
 * immutable replay; only a fresh reserved request examines the current version.
 * Body normalization is a trusted gateway responsibility, not SQL authentication. */
export async function writeActionDecision(c:WelcomeAdminContext,container:Container,input:unknown,wireInput:unknown):Promise<ActionDecisionReceipt>{
 const r=ref(input),a=actor(c),w=exact(wireInput,['method','path','context','actionKey','actionVersion','observedStateHash','body']);
 if(!matchesOriginalActionWire(pending(r),w))return bad();const body=captureActionDecisionBody(w.body);
 if(body.requestKey!==r.requestId||body.operation!==r.operation)return bad();
 const wireText=JSON.stringify({version:1,method:w.method,path:w.path,context:w.context,actionKey:w.actionKey,actionVersion:w.actionVersion,observedStateHash:w.observedStateHash,body:w.body});
 const normalized=Object.freeze({operation:body.operation,reason:body.reason,riskAccepted:body.riskAccepted,providerReferenceHash:body.providerReferenceHash});
 const commandText=JSON.stringify({version:1,corpId:r.corpId,actorId:a.id,reference:r,normalized});const cr=credential(a);
 return transact(a,container,r,true,async(tx)=>readActionDecisionReceipt(evidence(await tx.execute(sql`SELECT public.wcb_action_decide_v231(${commandText}::text,${wireText}::text,${cr}::text) AS evidence`)),pending(r)));
}
/** A null receipt is unresolved and never proves rollback or permits resending. */
export async function readActionOutcome(c:WelcomeAdminContext,container:Container,input:unknown):Promise<ActionOutcome>{
 const r=ref(input),a=actor(c),cr=credential(a);
 return transact(a,container,r,false,async(tx,scope)=>{const x=exact(evidence(await tx.execute(sql`SELECT public.wcb_action_outcome_v231(${scope.corpId}::text,${a.id}::integer,${cr}::text,${r.requestId}::text,${r.fingerprint}::text) AS evidence`)),['version','kind','requestId','fingerprint','receipt','authorization']);
  if(x.version!==1||x.kind!=='action-outcome'||x.requestId!==r.requestId||x.fingerprint!==r.fingerprint||x.authorization!=='HOLD')return bad();
  let receipt:ActionDecisionReceipt|null=null;if(x.receipt!==null){receipt=readActionDecisionReceipt(x.receipt,pending(r));if(receipt.kind!=='replayed')return bad();}
  return Object.freeze({version:1,kind:'action-outcome',requestId:r.requestId,fingerprint:r.fingerprint,receipt,authorization:'HOLD'});
 });
}
