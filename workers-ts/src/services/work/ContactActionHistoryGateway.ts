import {sql} from 'drizzle-orm';
import {withTx,type Container} from '@/lib/di';
import {acquireAdminAuthorityWriteBarrier,assertAdminAuthoritySession,loadAdminAuthorityLiveActor,type AdminAuthorityActor} from '@/services/admin/AdminAuthorityWriteService';
import {acquireAdminAuthorityMenuLock} from '@/migrations/adminAuthorityOperation';
import {observeContactActionScope,type ActionReadScope} from './ContactActionReadGateway';
import {readContactActionHistoryPage,type ContactActionHistoryPage} from './ContactActionHistoryContract';
import type {WelcomeAdminContext} from './EnterpriseWechatWelcomeCrudGateway';

export type ContactActionHistoryRequest=Readonly<{actionId:number;actionKey:string;scopeKey:string;page:number;limit:number;coverage:'decision-receipts-only'}>;
const bad=():never=>{throw Error('contact_action_history_unavailable');};
function exact(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return bad();const out:Record<string,unknown>=Object.create(null);if(Reflect.ownKeys(v).length!==keys.length)return bad();for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return bad();out[k]=d.value;}return out;}
function request(input:unknown):ContactActionHistoryRequest {const x=exact(input,['actionId','actionKey','scopeKey','page','limit','coverage']);const int=(v:unknown,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1&&v<=max;if(!int(x.actionId,2147483647)||!int(x.page,100000)||!int(x.limit,100)||typeof x.actionKey!=='string'||!/^[0-9a-f]{64}$/.test(x.actionKey)||typeof x.scopeKey!=='string'||!/^[0-9a-f]{64}$/.test(x.scopeKey)||x.coverage!=='decision-receipts-only')return bad();return Object.freeze(x) as unknown as ContactActionHistoryRequest;}
const same=(a:ActionReadScope,b:ActionReadScope)=>{if(a.corpId!==b.corpId||a.scopeKey!==b.scopeKey)return bad();};
function result(rows:unknown):unknown {if(!Array.isArray(rows)||rows.length!==1)return bad();const d=Object.getOwnPropertyDescriptor(rows,'0');if(!d||!('value'in d))return bad();return exact(d.value,['evidence']).evidence;}
/** Uninstalled audit reader. A current live manage administrator may inspect all
 * operators' normalized decision receipts for the server-observed corp and the
 * exact action identity. Current actor is not substituted for receipt.actorId.
 * This is an explicit candidate policy, not proof that historical PHP or the
 * actual commissioned permission graph already provided this endpoint.
 *
 * Old audit attribution remains unresolved. The RPC must return an explicitly
 * partial receipt-only page, never a fabricated complete legacy count. */
export async function readContactActionHistory(c:WelcomeAdminContext,container:Container,input:unknown):Promise<ContactActionHistoryPage>{
 const r=request(input),a:AdminAuthorityActor=Object.freeze({id:c.get('adminId') as number,authVersion:c.get('socketAuthVersion') as string,expiresAt:c.get('socketTokenExp') as number});assertAdminAuthoritySession(a);
 const scope=await observeContactActionScope(container);if(r.scopeKey!==scope.scopeKey)return bad();
 const queryText=JSON.stringify({page:r.page,limit:r.limit,coverage:r.coverage});
 return withTx(container,async tx=>{
  await acquireAdminAuthorityWriteBarrier(tx);await tx.execute(sql`SET LOCAL lock_timeout='1s'`);await acquireAdminAuthorityMenuLock(tx);
  if((await loadAdminAuthorityLiveActor(tx,a,'enterprise_wechat.manage')).id!==a.id)return bad();same(scope,await observeContactActionScope(container));
  const page=readContactActionHistoryPage(result(await tx.execute(sql`SELECT public.wcb_action_history_v233(${scope.corpId}::text,${r.actionId}::integer,${r.actionKey}::text,${queryText}::jsonb) AS evidence`)),{corpId:scope.corpId,actionId:r.actionId,actionKey:r.actionKey,page:r.page,limit:r.limit});
  if(page.coverage!=='decision-receipts-only'||page.legacyAvailability!=='unavailable')return bad();
  same(scope,await observeContactActionScope(container));if((await loadAdminAuthorityLiveActor(tx,a,'enterprise_wechat.manage')).id!==a.id)return bad();assertAdminAuthoritySession(a);return page;
 });
}
