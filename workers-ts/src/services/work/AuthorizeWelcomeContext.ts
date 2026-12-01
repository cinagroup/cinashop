import {withTx,type Container} from '@/lib/di';
import {acquireAdminAuthorityWriteBarrier,assertAdminAuthoritySession,loadAdminAuthorityLiveActor,type AdminAuthorityActor} from '@/services/admin/AdminAuthorityWriteService';
import {acquireAdminAuthorityMenuLock} from '@/migrations/adminAuthorityOperation';
import {isWelcomeConfigObservation,type WelcomeConfigObservation} from './WelcomeTrustedAssembly';
export interface ContextIdentity {get(key:'adminId'|'socketAuthVersion'|'socketTokenExp'):unknown}
export type WelcomeContextReceipt=Readonly<{version:2;kind:'welcome-context';scopeKey:string;actorId:number;corpId:string;authorization:'HOLD'}>;
/** Uses existing authority routines. Config observation is outside this tx and
 * must be independently re-read/locked by a future same-tx implementation. */
export async function authorizeWelcomeContext(c:ContextIdentity,container:Container,scope:WelcomeConfigObservation):Promise<WelcomeContextReceipt>{
 if(!isWelcomeConfigObservation(scope))throw Error('welcome_context_invalid');
 const actor=Object.freeze({id:c.get('adminId') as number,authVersion:c.get('socketAuthVersion') as string,expiresAt:c.get('socketTokenExp') as number});
 assertAdminAuthoritySession(actor);
 const key=scope.scopeKey;
 return withTx(container,async tx=>{
  await acquireAdminAuthorityWriteBarrier(tx);await acquireAdminAuthorityMenuLock(tx);
  const live=await loadAdminAuthorityLiveActor(tx,actor as AdminAuthorityActor,'enterprise_wechat.view');
  if(live.id!==actor.id)throw Error('welcome_context_invalid');
  const final=await loadAdminAuthorityLiveActor(tx,actor as AdminAuthorityActor,'enterprise_wechat.view');
  if(final.id!==actor.id)throw Error('welcome_context_invalid');
  assertAdminAuthoritySession(actor);
  return Object.freeze({version:2 as const,kind:'welcome-context' as const,scopeKey:key,actorId:actor.id,corpId:scope.corpId,authorization:'HOLD' as const});
 });
}
