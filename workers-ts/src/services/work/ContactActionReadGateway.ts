import { lockWelcomeConfigTable } from './WelcomeRecoveryScope';
import {sql} from 'drizzle-orm';
import {createHash} from 'node:crypto';
import {normalizeConfigScalar} from '@/utils/config';
import {withTx,type Container,type DbClient} from '@/lib/di';
import {acquireAdminAuthorityWriteBarrier,assertAdminAuthoritySession,loadAdminAuthorityLiveActor,type AdminAuthorityActor,type AdminAuthorityLiveActor} from '@/services/admin/AdminAuthorityWriteService';
import {acquireAdminAuthorityMenuLock} from '@/migrations/adminAuthorityOperation';
import type {WelcomeAdminContext} from './EnterpriseWechatWelcomeCrudGateway';
import {captureDecisionObservation,decisionOperations,type ContactActionStatus,type ContactActionType,type DecisionObservation,type DecisionOperation} from './ContactActionDecisionContract';
export type ActionReadScope=Readonly<{corpId:string;scopeKey:string}>;
export type ActionListQuery=Readonly<{version:1;page:number;limit:number;status:ContactActionStatus|null;actionType:ContactActionType|null}>;
export type ActionListRow=Readonly<{id:number;actionType:ContactActionType;status:ContactActionStatus;attemptCount:number;dispatchCount:number;deadlineTime:number;lastErrorCode:string;providerCode:number|null;processedTime:number;updateTime:number}>;
export type ActionList=Readonly<{version:1;kind:'action-list';list:readonly ActionListRow[];count:number;page:number;limit:number;actorId:number;corpId:string;scopeKey:string;readOnly:true;authorization:'HOLD'}>;
export type ActionContext=Readonly<DecisionObservation & {version:1;kind:'action-context';candidateOperations:readonly DecisionOperation[];actorId:number;scopeKey:string;readOnly:true;authorization:'HOLD'}>;
const statuses=['PENDING','ENQUEUING','ENQUEUED','PROCESSING','RETRYABLE','SUCCEEDED','SKIPPED','EXPIRED','UNKNOWN','DEAD','CLOSED'];
const types=['WELCOME_SEND','AUTO_TAG','CLIENT_UID_LINK'];
const bad=():never=>{throw Error('contact_action_read_invalid');};
const observedScopes=new WeakMap<object, string>();
const int=(v:unknown,min=0,max=2147483647):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
function exact(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return bad();const all=Reflect.ownKeys(v);if(all.length!==keys.length||all.some(k=>typeof k!=='string'||!keys.includes(k)))return bad();const r:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return bad();r[k]=d.value;}return r;}
function array(v:unknown,strict=false):unknown[]{if(!Array.isArray(v)||(strict&&(Object.getPrototypeOf(v)!==Array.prototype||Reflect.ownKeys(v).length!==v.length+1)))return bad();const out:unknown[]=[];for(let i=0;i<v.length;i++){const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!d.enumerable||!('value'in d))return bad();out.push(d.value);}return out;}
/** Fixed DAO observation only: this neither locks config in the SQL transaction nor proves tenant authority. */
export async function observeContactActionScope(container:Pick<Container,'systemConfigDao'>):Promise<ActionReadScope>{const dao=container.systemConfigDao;if(!dao||typeof dao.getValuesWithPresence!=='function')return bad();const root=exact(await dao.getValuesWithPresence(['wechat_work_corpid']),['wechat_work_corpid']),value=exact(root.wechat_work_corpid,['exists','value']);if(value.exists!==true||typeof value.value!=='string')return bad();const corpId=normalizeConfigScalar(value.value);if(!/^[A-Za-z0-9_-]{1,18}$/.test(corpId))return bad();const scopeKey=createHash('sha256').update(JSON.stringify({domain:'contact-action-read-context-v1',exists:true,value:value.value,corpId}),'utf8').digest('hex');const s=Object.freeze({corpId,scopeKey});observedScopes.set(s,value.value);return s;}
function scope(input:unknown):ActionReadScope{if(!input||typeof input!=='object'||!observedScopes.has(input))return bad();const x=exact(input,['corpId','scopeKey']);if(typeof x.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/.test(x.corpId)||typeof x.scopeKey!=='string'||!/^[0-9a-f]{64}$/.test(x.scopeKey))return bad();return input as ActionReadScope;}
function sameScope(a:ActionReadScope,b:ActionReadScope):void{if(a.corpId!==b.corpId||a.scopeKey!==b.scopeKey)bad();}
function query(input:unknown):ActionListQuery{const x=exact(input,['version','page','limit','status','actionType']);if(x.version!==1||!int(x.page,1,100000)||!int(x.limit,1,100)||(x.status!==null&&!statuses.includes(x.status as string))||(x.actionType!==null&&!types.includes(x.actionType as string)))return bad();return Object.freeze(x) as unknown as ActionListQuery;}
function actor(c:WelcomeAdminContext):AdminAuthorityActor{const a=Object.freeze({id:c.get('adminId') as number,authVersion:c.get('socketAuthVersion') as string,expiresAt:c.get('socketTokenExp') as number});assertAdminAuthoritySession(a);return a;}
function result(rows:unknown):unknown{const a=array(rows);if(a.length!==1)return bad();return exact(a[0],['evidence']).evidence;}
export type ActionReadGuard = (tx: DbClient, actor: AdminAuthorityActor, live: AdminAuthorityLiveActor,
  scope: ActionReadScope) => Promise<void>;

/** Pin the exact platform config that generated the opaque scope key. A
 * duplicate row must not select a different corporation by sort order. */
export async function assertLockedContactActionScope(tx: DbClient, sc: ActionReadScope) {
  const raw = observedScopes.get(sc);
  if (raw === undefined) return bad();
  await lockWelcomeConfigTable(tx);
  const rows = await tx.execute<{ value: string | null }>(sql`
    SELECT CASE WHEN pg_catalog.octet_length(value) <= 20000 THEN value ELSE NULL END AS value
    FROM ONLY public.system_config
    WHERE menu_name = 'wechat_work_corpid' AND is_store = 0 LIMIT 2`);
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.value !== raw) return bad();
}

async function run<T>(c: WelcomeAdminContext, container: Container, sc: ActionReadScope, permission: string,
  guard: ActionReadGuard | undefined, read: (tx: DbClient, a: AdminAuthorityActor) => Promise<T>): Promise<T> {
  const a = actor(c);
  return withTx(container, async tx => {
    await acquireAdminAuthorityWriteBarrier(tx);
    await tx.execute(sql`SET LOCAL lock_timeout='1s'`);
    await acquireAdminAuthorityMenuLock(tx);
    const check = async () => {
      const live = await loadAdminAuthorityLiveActor(tx, a, permission);
      if (live.id !== a.id) return bad();
      if (guard) await guard(tx, a, live, sc);
      else sameScope(sc, await observeContactActionScope(container));
    };
    await check();
    const value = await read(tx, a);
    await check();
    assertAdminAuthoritySession(a);
    return value;
  });
}
export async function listContactActions(c:WelcomeAdminContext,container:Container,inputScope:ActionReadScope,inputQuery:ActionListQuery,guard?:ActionReadGuard):Promise<ActionList>{const sc=scope(inputScope),q=query(inputQuery),qtext=JSON.stringify(q);return run(c,container,sc,'enterprise_wechat.view',guard,async(tx,a)=>{const r=exact(result(await tx.execute(sql`SELECT public.wcb_action_list_v229(${sc.corpId}::text,${qtext}::jsonb) AS evidence`)),['version','kind','list','count','page','limit','authorization']);if(r.version!==1||r.kind!=='action-list'||r.authorization!=='HOLD'||r.page!==q.page||r.limit!==q.limit||!int(r.count,0,Number.MAX_SAFE_INTEGER))return bad();const seen=new Set<number>();const rows=array(r.list,true).map(v=>{const x=exact(v,['id','actionType','status','attemptCount','dispatchCount','deadlineTime','lastErrorCode','providerCode','processedTime','updateTime']);if(!int(x.id,1)||seen.has(x.id)||!types.includes(x.actionType as string)||!statuses.includes(x.status as string)||!int(x.attemptCount)||!int(x.dispatchCount)||!int(x.deadlineTime)||typeof x.lastErrorCode!=='string'||[...x.lastErrorCode].length>64||(x.providerCode!==null&&!int(x.providerCode,-2147483648))||!int(x.processedTime)||!int(x.updateTime)||(q.status!==null&&x.status!==q.status)||(q.actionType!==null&&x.actionType!==q.actionType))return bad();seen.add(x.id);return Object.freeze(x) as unknown as ActionListRow;});const expected=Math.min(q.limit,Math.max(0,(r.count as number)-(q.page-1)*q.limit));if(rows.length!==expected)return bad();return Object.freeze({version:1,kind:'action-list',list:Object.freeze(rows),count:r.count as number,page:q.page,limit:q.limit,actorId:a.id,corpId:sc.corpId,scopeKey:sc.scopeKey,readOnly:true,authorization:'HOLD'});});}
export async function readContactActionContext(c:WelcomeAdminContext,container:Container,inputScope:ActionReadScope,actionId:number,guard?:ActionReadGuard):Promise<ActionContext>{const sc=scope(inputScope);if(!int(actionId,1))return bad();return run(c,container,sc,'enterprise_wechat.manage',guard,async(tx,a)=>{const r=exact(result(await tx.execute(sql`SELECT public.wcb_action_context_v229(${sc.corpId}::text,${actionId}::integer) AS evidence`)),['version','kind','corpId','actionId','actionKey','actionVersion','actionType','status','attemptCount','dispatchCount','updateTime','leaseVersion','observedStateHash','candidateOperations','authorization']);if(r.version!==1||r.kind!=='action-context'||r.authorization!=='HOLD'||r.corpId!==sc.corpId||r.actionId!==actionId)return bad();const observation=captureDecisionObservation({corpId:r.corpId,actionId:r.actionId,actionKey:r.actionKey,actionVersion:r.actionVersion,actionType:r.actionType,status:r.status,attemptCount:r.attemptCount,dispatchCount:r.dispatchCount,updateTime:r.updateTime,leaseVersion:r.leaseVersion,observedStateHash:r.observedStateHash});const expected=decisionOperations(observation.actionType,observation.status),got=array(r.candidateOperations,true);if(got.length!==expected.length||got.some((v,i)=>v!==expected[i]))return bad();return Object.freeze({...observation,version:1,kind:'action-context',candidateOperations:expected,actorId:a.id,scopeKey:sc.scopeKey,readOnly:true,authorization:'HOLD'});});}
