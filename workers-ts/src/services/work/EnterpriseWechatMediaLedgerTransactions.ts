import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import type {MediaLifecycleTransactions} from './EnterpriseWechatWelcomeMediaWorker';
/** Immutable server-observed tuple from the same fixed asset authorization and
 * R2 reader. This is an input to a trusted server dependency, not public API. */
export type PreparedAsset=Readonly<{assetHash:string;observation:Readonly<{holdId:string;corpId:string;eventId:number;authorHash:string;origin:'inline'|'inherited';sourceSnapshotHash:string;attachmentIndex:number;attachmentKind:'image'|'video'|'file'|'miniprogram';sourceRef:string;attachmentId:number}>}>;
type Tx=Pick<DbClient,'execute'>;
type Runner=<T>(f:(tx:Tx)=>Promise<T>)=>Promise<T>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,sha=/^[0-9a-f]{64}$/u;
const fail=():never=>{throw Error('media_ledger_transaction_invalid');};
function rec(v:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v))||Reflect.ownKeys(v).length!==keys.length)return fail();
 const out:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return fail();out[k]=d.value;}return out;
}
function select(rows:unknown):unknown {if(!Array.isArray(rows)||rows.length!==1)return fail();const d=Object.getOwnPropertyDescriptor(rows,'0');if(!d||!('value'in d))return fail();return rec(d.value,['evidence']).evidence;}
const sourceKeys=['kind','requestId','holdId','eventId','corpId','origin','sourceSnapshotHash','authorHash','attachmentIndex','attachmentKind','sourceRef','assetId','assetHash','credentialGeneration'] as const;
const observationKeys=['holdId','corpId','eventId','authorHash','origin','sourceSnapshotHash','attachmentIndex','attachmentKind','sourceRef','attachmentId'] as const;
const corp=/^[A-Za-z0-9_-]{1,18}$/u;
function text(v:unknown,max:number):v is string{return typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(v);}
function integer(v:unknown,min:number,max:number):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;}
function match(v:unknown,re:RegExp):v is string{return typeof v==='string'&&re.test(v);}
function identity(o:Record<string,unknown>):void{
 if(!match(o.holdId,uuid)||!match(o.corpId,corp)||!integer(o.eventId,1,2147483647)||!match(o.authorHash,sha)||!['inline','inherited'].includes(o.origin as string)||!match(o.sourceSnapshotHash,sha)||(o.origin==='inline'&&o.authorHash!==o.sourceSnapshotHash)||!integer(o.attachmentIndex,0,8)||!['image','video','file','miniprogram'].includes(o.attachmentKind as string)||!text(o.sourceRef,4096))return fail();
}
function decodeSource(v:unknown):Record<string,unknown>{
 const s=rec(v,sourceKeys);identity(s);
 if(s.kind!=='ready'||!match(s.requestId,uuid)||!match(s.assetHash,sha)||!match(s.credentialGeneration,sha)||!match(s.assetId,/^[1-9][0-9]{0,9}$/u)||Number(s.assetId)>2147483647)return fail();
 return s;
}
/** Transactions must be dedicated READ COMMITTED / RW purpose transactions,
 * one callback, no retries, rollback on callback errors, resolve after COMMIT.
 * This adapter cannot establish actual backend, COMMIT ACK or tenant authority. */
export function createMediaLedgerTransactions(run:Runner,prepareAsset:(holdId:string,index:number)=>Promise<PreparedAsset|undefined>):MediaLifecycleTransactions {
 return Object.freeze({
  async prepare(holdId:string,index:number){
   if(typeof holdId!=='string'||!uuid.test(holdId)||!Number.isSafeInteger(index)||index<0||index>8)return fail();
   const asset=await prepareAsset(holdId,index);if(asset===undefined)return Object.freeze({kind:'hold',holdId,attachmentIndex:index});
   const value=rec(asset,['assetHash','observation']),o=rec(value.observation,observationKeys);
   identity(o);if(!match(value.assetHash,sha)||o.holdId!==holdId||o.attachmentIndex!==index||!integer(o.attachmentId,1,2147483647))return fail();
   const expected:Readonly<Record<string,unknown>>=Object.freeze({...o,assetHash:value.assetHash});
   return run(async tx=>{
    const result=select(await tx.execute(sql`SELECT public.wcb_media_prepare_candidate_v1(${holdId}::uuid,${index}::integer,${value.assetHash}::text) AS evidence`));
    if(!result||typeof result!=='object')return fail();const k=Object.getOwnPropertyDescriptor(result,'kind');if(!k||!('value'in k))return fail();
    if(k.value==='hold'){const held=rec(result,['kind','holdId','attachmentIndex']);if(held.holdId!==holdId||held.attachmentIndex!==index)return fail();return Object.freeze(held);}
    const r=decodeSource(result);
    if(r.kind!=='ready'||typeof r.requestId!=='string'||!uuid.test(r.requestId)||r.assetHash!==expected.assetHash||r.assetId!==String(expected.attachmentId))return fail();
    for(const key of ['holdId','corpId','eventId','authorHash','origin','sourceSnapshotHash','attachmentIndex','attachmentKind','sourceRef'] as const)if(r[key]!==expected[key])return fail();
    return Object.freeze(r);
   });
  },
  async mark(source:Parameters<MediaLifecycleTransactions['mark']>[0],assetHash:string){
   const s=decodeSource(source);if(typeof assetHash!=='string'||!sha.test(assetHash)||s.assetHash!==assetHash)return fail();const raw=JSON.stringify(s);
   return run(async tx=>select(await tx.execute(sql`SELECT public.wcb_media_mark_candidate_v1(${raw}::text,${assetHash}::text) AS evidence`)));
  },
  async finish(source:Parameters<MediaLifecycleTransactions['finish']>[0],mark:Parameters<MediaLifecycleTransactions['finish']>[1],outcome:unknown){
   const s=decodeSource(source),m=rec(mark,['kind','requestId','markId']);if(m.kind!=='marked'||m.requestId!==s.requestId||typeof m.markId!=='string'||!uuid.test(m.markId))return fail();
   if(!outcome||typeof outcome!=='object')return fail();const d=Object.getOwnPropertyDescriptor(outcome,'kind');if(!d||!('value'in d))return fail();
   const o=rec(outcome,d.value==='UNKNOWN'?['kind']:d.value==='ACK'?['kind','type','mediaId','createdAt']:fail());
   // Copies contain only primitive fields; no caller toJSON/getters reach JSON.stringify.
   for(const x of [s,m,o])for(const v of Object.values(x))if(v!==null&&!['string','number','boolean'].includes(typeof v))return fail();
   const a=JSON.stringify(s),b=JSON.stringify(m),c=JSON.stringify(o);
   return run(async tx=>select(await tx.execute(sql`SELECT public.wcb_media_finish_candidate_v1(${a}::text,${b}::text,${c}::text) AS evidence`)));
  }
 });
}
