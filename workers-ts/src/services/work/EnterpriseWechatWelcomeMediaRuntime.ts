import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import type {Env} from '@/env';
import {prepareQueueTx} from './EnterpriseWechatCallbackQueuePorts';
import type {AssetObservation} from './EnterpriseWechatAssetObservation';
import {createContentBoundAssetReader} from './EnterpriseWechatAssetContent';
import {createMediaLedgerTransactions,type PreparedAsset} from './EnterpriseWechatMediaLedgerTransactions';
import {createWelcomeMediaWorker} from './EnterpriseWechatWelcomeMediaWorker';
import {readMediaCredentialContext,openMediaCredentialAuthority} from './EnterpriseWechatMediaCredential';
import {materialCopy as copy,materialRow as row,materialUuid as uuid} from './EnterpriseWechatWelcomeMaterialData';
export type MediaEnv=Pick<Env,'CONFIG_KV'|'WECHAT_WORK_EXTERNAL_CONTACT_SECRET'>&{ASSETS_BUCKET:Pick<R2Bucket,'get'>};
type Tx=Pick<DbClient,'execute'>;
function invalid():never{throw Error('welcome_media_runtime_invalid');}
const sourceTuple=['holdId','corpId','eventId','authorHash','origin','sourceSnapshotHash','attachmentIndex','attachmentKind','sourceRef'] as const;
const tuple=[...sourceTuple,'attachmentId'] as const;
/** One fixed, dedicated server purpose capability. Constructor scope is read by
 * the separate owned-purpose wrapper, never an HTTP input. Native role/source,
 * both admin permissions and all-writer/COMMIT evidence remain uncommissioned. */
export function createWelcomeMediaRuntime(db:Pick<DbClient,'transaction'>,env:MediaEnv,server:Readonly<{corpId:string;assetOrigin:string}>,fetcher:typeof fetch=fetch){
 if(!db||typeof db.transaction!=='function'||!server||typeof server.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(server.corpId))return invalid();
 const corpId=server.corpId,contentReader=createContentBoundAssetReader(server.assetOrigin),bucket=env.ASSETS_BUCKET;
 let closed=false,closing=false,failed=false,pending:Promise<unknown>|undefined;
 const active=()=>{if(closed||failed)return invalid();};
 const runTx=async<T>(fn:(tx:Tx)=>Promise<T>):Promise<T>=>{
  active();let invoked=false,complete=false,open=true,violated=false,result:T|undefined;
  try{await db.transaction(async raw=>{
   if(!open||invoked){violated=true;return invalid();}invoked=true;
   const actual=raw as unknown as DbClient;
   const check=()=>{active();if(!open||violated)return invalid();};
   const tx=new Proxy(actual,{get(target,key){const value=Reflect.get(target,key,target);if(key==='execute'&&typeof value==='function')return(...args:unknown[])=>{check();return Reflect.apply(value,target,args);};return typeof value==='function'?value.bind(target):value;}});
   await prepareQueueTx(tx);check();
   const values=await tx.execute<{result:unknown}>(sql`SELECT public.wcb_channel_purpose_context_candidate_v1() AS result`);check();
   if(!Array.isArray(values)||values.length!==1)return invalid();const d=Object.getOwnPropertyDescriptor(values,'0');if(!d||!('value'in d))return invalid();
   const c=row(row(copy(d.value),['result']).result,['version','kind','corpId','authorization']);if(c.version!==1||c.kind!=='registered'||c.corpId!==corpId||c.authorization!=='HOLD')return invalid();
   result=await fn(tx);check();complete=true;return result;
  },{isolationLevel:'read committed',accessMode:'read write'});}finally{open=false;}
  active();if(!invoked||!complete||violated)return invalid();return result as T;
 };
 const readAsset=async(holdId:string,index:number)=>{const asset=await runTx(tx=>contentReader.read(tx,bucket,holdId,index));active();if(asset&&asset.observation.corpId!==corpId)return invalid();return asset;};
 const preparedObservation=(obs:AssetObservation):PreparedAsset['observation']=>Object.freeze(Object.fromEntries(tuple.map(k=>[k,obs[k]]))) as PreparedAsset['observation'];
 return Object.freeze({
  run(holdId:string,index:number):Promise<Readonly<{kind:'hold'|'recorded';authorization:'HOLD'}>>{
   if(closed||closing||failed||pending||typeof holdId!=='string'||!uuid.test(holdId)||!Number.isSafeInteger(index)||index<0||index>8)return Promise.reject(Error('welcome_media_runtime_invalid'));
   const operation=(async()=>{
    const authority=await openMediaCredentialAuthority(()=>runTx(tx=>readMediaCredentialContext(tx,holdId)),env,holdId,fetcher);active();
    if(!authority)return Object.freeze({kind:'hold' as const,authorization:'HOLD' as const});if(authority.corpId!==corpId)return invalid();
    const transactions=createMediaLedgerTransactions(runTx,async(id,i)=>{const asset=await readAsset(id,i);active();return asset?Object.freeze({assetHash:asset.bytes.assetHash,observation:preparedObservation(asset.observation)}):undefined;});
    const worker=createWelcomeMediaWorker({transactions,
     readApprovedAsset:async source=>{const asset=await readAsset(source.holdId,source.attachmentIndex);active();if(!asset)return invalid();const obs=asset.observation;
      if(sourceTuple.some(k=>source[k]!==obs[k])||source.assetId!==asset.bytes.assetId||source.assetHash!==asset.bytes.assetHash)return invalid();
      return {filename:asset.bytes.filename,contentType:asset.bytes.contentType,bytes:new Uint8Array(asset.bytes.bytes)};
     },providerFor:async(corp,generation)=>{active();const provider=await authority.providerFor(corp,generation);active();return provider;}});
    const result=await worker.run(holdId,index);active();return result;
   })();pending=operation;
   void operation.then(()=>{if(pending===operation)pending=undefined;},()=>{failed=true;if(pending===operation)pending=undefined;});
   return operation;
  },
  /** Stop new work first, drain an already-started historical outcome, then
   * close. No code here can cancel an already-issued external request. */
  async close(){closing=true;const detached=!!pending;if(pending)try{await pending;}catch{failed=true;}closed=true;if(detached||failed)throw Error('welcome_media_runtime_failed_or_detached');}
 });
}
