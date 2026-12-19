import {withTx,type Container} from '@/lib/di';
import {acquireAdminAuthorityWriteBarrier,assertAdminAuthoritySession,loadAdminAuthorityLiveActor,type AdminAuthorityActor} from '@/services/admin/AdminAuthorityWriteService';
import type { WelcomeReadGuard } from './EnterpriseWechatWelcomeCrudGateway';
import {acquireAdminAuthorityMenuLock} from '@/migrations/adminAuthorityOperation';
import {assertLockedWelcomeConfiguration,isWelcomeConfigObservation,type WelcomeConfigObservation} from './WelcomeTrustedAssembly';
export interface ContextIdentity {get(key:'adminId'|'socketAuthVersion'|'socketTokenExp'):unknown}
export type WelcomeContextReceipt=Readonly<{version:2;kind:'welcome-context';scopeKey:string;actorId:number;corpId:string;authorization:'HOLD'}>;
/** Publish the observed context after confirming its raw configuration under the transaction lock. */
export async function authorizeWelcomeContext(c:ContextIdentity,container:Container,scope:WelcomeConfigObservation,guard?:WelcomeReadGuard):Promise<WelcomeContextReceipt>{
 if(!isWelcomeConfigObservation(scope))throw Error('welcome_context_invalid');
 const actor=Object.freeze({id:c.get('adminId') as number,authVersion:c.get('socketAuthVersion') as string,expiresAt:c.get('socketTokenExp') as number});
 assertAdminAuthoritySession(actor);
 const key=scope.scopeKey;
 return withTx(container,async tx=>{
  await acquireAdminAuthorityWriteBarrier(tx);await acquireAdminAuthorityMenuLock(tx);
  const live=await loadAdminAuthorityLiveActor(tx,actor as AdminAuthorityActor,'enterprise_wechat.view');
  if(live.id!==actor.id)throw Error('welcome_context_invalid');
  if (guard) await guard(tx,actor);
  await assertLockedWelcomeConfiguration(tx,scope);
  if (guard) await guard(tx,actor);
  const final=await loadAdminAuthorityLiveActor(tx,actor as AdminAuthorityActor,'enterprise_wechat.view');
  if(final.id!==actor.id)throw Error('welcome_context_invalid');
  assertAdminAuthoritySession(actor);
  return Object.freeze({version:2 as const,kind:'welcome-context' as const,scopeKey:key,actorId:actor.id,corpId:scope.corpId,authorization:'HOLD' as const});
 });
}
