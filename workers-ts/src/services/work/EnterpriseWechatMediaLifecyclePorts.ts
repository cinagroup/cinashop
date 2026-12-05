import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import type {MediaLifecycleTransactions} from './EnterpriseWechatWelcomeMediaWorker';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const sha=/^[0-9a-f]{64}$/u,corp=/^[A-Za-z0-9_-]{1,18}$/u,media=/^[A-Za-z0-9_@.-]{1,512}$/u;
const invalid=():never=>{throw Error('media_lifecycle_receipt_invalid');};
function obj(v:unknown,keys:string[]):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v))||Reflect.ownKeys(v).length!==keys.length)return invalid();
 const out:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return invalid();out[k]=d.value;}return out;
}
function single(rows:unknown):unknown{
 if(!Array.isArray(rows)||rows.length!==1)return invalid();
 const rd=Object.getOwnPropertyDescriptor(rows,'0');if(!rd||!('value'in rd))return invalid();return obj(rd.value,['evidence']).evidence;
}
function small(x:unknown,max:number):x is string{return typeof x==='string'&&x.length>0&&x.length<=max&&!/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(x);}
function number(x:unknown,min:number,max:number):x is number{return typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;}
function valid(x:unknown,re:RegExp):x is string{return typeof x==='string'&&re.test(x);}
export type MediaObservations=Readonly<{version:1;kind:'unavailable';holdId:string;corpId:string;eventId:number;reason:'source_held'|'media_uncommissioned';authorization:'HOLD';requiresTrustedTransactionVerification:true}>
 | Readonly<{version:1;kind:'observed';holdId:string;corpId:string;eventId:number;authorHash:string;origin:'inline'|'inherited';sourceSnapshotHash:string;credentialGeneration:string;dbNow:number;entries:readonly Readonly<{index:number;kind:'image'|'video'|'file'|'miniprogram';sourceRef:string;mediaId:string;expiresAt:number}>[];authorization:'HOLD';requiresTrustedTransactionVerification:true}>;
/** Strictly decoded data only. Even observed means HOLD and requires same-tx
 * revalidation of origin, generation, all writer and tenant/source authority. */
export async function readWelcomeMediaObservations(tx:Pick<DbClient,'execute'>,holdId:string):Promise<MediaObservations>{
 if(!tx||typeof tx.execute!=='function'||!valid(holdId,uuid))return invalid();
 return decodeWelcomeMediaObservations(single(await tx.execute<{evidence:unknown}>(sql`SELECT public.wcb_channel_welcome_media_observations_candidate_v1(${holdId}::uuid) AS evidence`)),holdId);
}
/** Data decoder only: not source or byte authority. */
export function decodeWelcomeMediaObservations(v:unknown,holdId:string):MediaObservations {
 if(!valid(holdId,uuid)||!v||typeof v!=='object')return invalid();const k=Object.getOwnPropertyDescriptor(v,'kind');if(!k||!('value'in k))return invalid();
 const common=['version','kind','holdId','corpId','eventId','authorization','requiresTrustedTransactionVerification'];
 const o=obj(v,k.value==='unavailable'?[...common,'reason']:k.value==='observed'?[...common,'authorHash','origin','sourceSnapshotHash','credentialGeneration','dbNow','entries']:invalid());
 if(o.version!==1||o.holdId!==holdId||!valid(o.corpId,corp)||!number(o.eventId,1,2147483647)||o.authorization!=='HOLD'||o.requiresTrustedTransactionVerification!==true)return invalid();
 if(o.kind==='unavailable'){if(!['source_held','media_uncommissioned'].includes(o.reason as string))return invalid();return Object.freeze(o) as unknown as MediaObservations;}
 if(o.kind!=='observed'||!valid(o.authorHash,sha)||!valid(o.sourceSnapshotHash,sha)||!['inline','inherited'].includes(o.origin as string)||(o.origin==='inline'&&o.authorHash!==o.sourceSnapshotHash)||!small(o.credentialGeneration,128)||!number(o.dbNow,1,2147483647)||!Array.isArray(o.entries)||Object.getPrototypeOf(o.entries)!==Array.prototype||o.entries.length>9||Reflect.ownKeys(o.entries).length!==o.entries.length+1)return invalid();
 const seen=new Set<number>(),out=[];for(let i=0;i<o.entries.length;i++){
  const d=Object.getOwnPropertyDescriptor(o.entries,String(i));if(!d||!('value'in d))return invalid();const e=obj(d.value,['index','kind','sourceRef','mediaId','expiresAt']);
  if(!number(e.index,0,8)||seen.has(e.index)||!['image','video','file','miniprogram'].includes(e.kind as string)||!small(e.sourceRef,4096)||!valid(e.mediaId,media)||!number(e.expiresAt,(o.dbNow as number)+1,2147483647))return invalid();
  seen.add(e.index);out.push(Object.freeze(e));
 }
 o.entries=Object.freeze(out);return Object.freeze(o) as unknown as MediaObservations;
}
/** These fixed SQL calls each use a separate transaction with COMMIT ACK before
 * resolving. The actual runner must provide same physical tx, rollback on error,
 * single callback and no retries; the interface alone cannot establish that. */
export function createMediaLifecycleTransactions(run:<T>(f:(tx:Pick<DbClient,'execute'>)=>Promise<T>)=>Promise<T>):MediaLifecycleTransactions {
 return Object.freeze({
  async prepare(holdId:string,index:number){return run(async tx=>single(await tx.execute(sql`SELECT public.wcb_media_prepare_candidate_v1(${holdId}::uuid,${index}::integer) AS evidence`)));},
  async mark(source:Parameters<MediaLifecycleTransactions['mark']>[0],assetHash:Parameters<MediaLifecycleTransactions['mark']>[1]){const raw=JSON.stringify(source);return run(async tx=>single(await tx.execute(sql`SELECT public.wcb_media_mark_candidate_v1(${raw}::text,${assetHash}::text) AS evidence`)));},
  async finish(source:Parameters<MediaLifecycleTransactions['finish']>[0],mark:Parameters<MediaLifecycleTransactions['finish']>[1],outcome:Parameters<MediaLifecycleTransactions['finish']>[2]){const a=JSON.stringify(source),b=JSON.stringify(mark),c=JSON.stringify(outcome);return run(async tx=>single(await tx.execute(sql`SELECT public.wcb_media_finish_candidate_v1(${a}::text,${b}::text,${c}::text) AS evidence`)));}
 });
}
