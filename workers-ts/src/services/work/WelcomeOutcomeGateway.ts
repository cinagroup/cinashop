import {sql} from 'drizzle-orm';
import {withTx,type Container} from '@/lib/di';
import {acquireAdminAuthorityWriteBarrier,assertAdminAuthoritySession,loadAdminAuthorityLiveActor,type AdminAuthorityActor} from '@/services/admin/AdminAuthorityWriteService';
import {acquireAdminAuthorityMenuLock} from '@/migrations/adminAuthorityOperation';
import {normalizeConfigScalar} from '@/utils/config';
import {welcomeActorCredential} from './WelcomeActorCredential';
import {assertLockedWelcomeRecoveryCorp} from './WelcomeRecoveryScope';
import type {WelcomeAdminContext,WelcomeWriteReceipt} from './EnterpriseWechatWelcomeCrudGateway';
export type RecoveryIdentity=Readonly<{version:1;kind:'welcome-recovery-context';actorId:number;corpId:string;authorization:'HOLD'}>;
export type OutcomeReceipt=Readonly<{version:1;kind:'recorded'|'unresolved';requestId:string;fingerprint:string;receipt:WelcomeWriteReceipt|null;authorization:'HOLD'}>;
const bad=():never=>{throw Error('welcome_outcome_invalid');};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash=/^[0-9a-f]{64}$/;
function own(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return bad();const k=Reflect.ownKeys(v);if(k.length!==keys.length||k.some(x=>typeof x!=='string'||!keys.includes(x)))return bad();const o:Record<string,unknown>=Object.create(null);for(const key of keys){const d=Object.getOwnPropertyDescriptor(v,key);if(!d||!d.enumerable||!('value'in d))return bad();o[key]=d.value;}return o;}
function actor(c:WelcomeAdminContext):AdminAuthorityActor{const a=Object.freeze({id:c.get('adminId') as number,authVersion:c.get('socketAuthVersion') as string,expiresAt:c.get('socketTokenExp') as number});assertAdminAuthoritySession(a);return a;}
function integer(x:unknown):x is number{return typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=2147483647;}
/** Reads only the real corp config key; filter configuration is not fetched or
 * compiled. This observation is not a tenant authorization or DB lock. */
export async function observeRecoveryCorp(container:Pick<Container,'systemConfigDao'>):Promise<string>{
 const dao=container.systemConfigDao;if(!dao||typeof dao.getValuesWithPresence!=='function')return bad();
 const raw=own(await dao.getValuesWithPresence(['wechat_work_corpid']),['wechat_work_corpid']);const x=own(raw.wechat_work_corpid,['exists','value']);if(x.exists!==true||typeof x.value!=='string')return bad();const corp=normalizeConfigScalar(x.value);if(!/^[A-Za-z0-9_-]{1,18}$/.test(corp))return bad();return corp;
}
async function live(tx:Parameters<typeof acquireAdminAuthorityWriteBarrier>[0],a:AdminAuthorityActor):Promise<void>{const row=await loadAdminAuthorityLiveActor(tx,a,'enterprise_wechat.manage');if(row.id!==a.id)return bad();}
export async function recoveryContext(c:WelcomeAdminContext,container:Container,corpId:string):Promise<RecoveryIdentity>{
 if(!/^[A-Za-z0-9_-]{1,18}$/.test(corpId))return bad();const a=actor(c);return withTx(container,async tx=>{await acquireAdminAuthorityWriteBarrier(tx);await tx.execute(sql`SET LOCAL lock_timeout='1s'`);await acquireAdminAuthorityMenuLock(tx);await live(tx,a);await assertLockedWelcomeRecoveryCorp(tx,corpId);await live(tx,a);assertAdminAuthoritySession(a);return Object.freeze({version:1,kind:'welcome-recovery-context',actorId:a.id,corpId,authorization:'HOLD'});});
}
export async function readWelcomeOutcome(c:WelcomeAdminContext,container:Container,corpId:string,requestId:string,fingerprint:string):Promise<OutcomeReceipt>{
 if(!/^[A-Za-z0-9_-]{1,18}$/.test(corpId)||typeof requestId!=='string'||!uuid.test(requestId)||typeof fingerprint!=='string'||!hash.test(fingerprint))return bad();const a=actor(c);const credential=await welcomeActorCredential(a);
 return withTx(container,async tx=>{await acquireAdminAuthorityWriteBarrier(tx);await tx.execute(sql`SET LOCAL lock_timeout='1s'`);await acquireAdminAuthorityMenuLock(tx);await live(tx,a);await assertLockedWelcomeRecoveryCorp(tx,corpId);
  const rows=await tx.execute(sql`SELECT public.wcb_welcome_outcome_v225(${corpId}::text,${requestId}::text,${a.id}::integer,${fingerprint}::text,${credential}::text) AS evidence`);
  if(!Array.isArray(rows)||rows.length!==1)return bad();const d=Object.getOwnPropertyDescriptor(rows,'0');if(!d||!('value'in d))return bad();const r=own(own(d.value,['evidence']).evidence,['version','kind','requestId','fingerprint','receipt','authorization']);
  if(r.version!==1||!['recorded','unresolved'].includes(r.kind as string)||r.requestId!==requestId||r.fingerprint!==fingerprint||r.authorization!=='HOLD')return bad();
  let receipt:WelcomeWriteReceipt|null=null;if(r.kind==='recorded'){const x=own(r.receipt,['version','kind','operation','requestId','welcomeId','revision','ownerDigest','authorization']);if(x.version!==1||x.kind!=='replayed'||!['create','update','delete'].includes(x.operation as string)||x.requestId!==requestId||!integer(x.welcomeId)||!integer(x.revision)||typeof x.ownerDigest!=='string'||!hash.test(x.ownerDigest)||x.authorization!=='HOLD')return bad();receipt=Object.freeze(x) as unknown as WelcomeWriteReceipt;}else if(r.receipt!==null)return bad();
  await live(tx,a);assertAdminAuthoritySession(a);return Object.freeze({version:1,kind:r.kind as 'recorded'|'unresolved',requestId,fingerprint,receipt,authorization:'HOLD'});
 });
}
