import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import {createWelcomeAssetObserver} from './EnterpriseWechatAssetObservation';
import {materialCopy as copy,materialRow as row,materialUuid as uuid,materialSha as sha} from './EnterpriseWechatWelcomeMaterialData';
const tuple=['holdId','corpId','eventId','authorHash','origin','sourceSnapshotHash','attachmentIndex','attachmentKind','sourceRef','attachmentId'] as const;
function fail():never{throw Error('asset_content_invalid');}
/** Fixed server capability, not caller approval. SQL hashes rely on the trusted
 * gateway and fixed worker; they cannot independently authenticate R2 bytes. */
export function createContentBoundAssetReader(assetOrigin:string){
 const observer=createWelcomeAssetObserver(assetOrigin);
 return Object.freeze({async read(tx:Pick<DbClient,'execute'>,bucket:Pick<R2Bucket,'get'>,holdId:string,index:number){
  const observation=await observer.observe(tx,holdId,index);if(observation.kind==='unavailable')return undefined;
  const values=await tx.execute<{evidence:unknown}>(sql`SELECT public.wcb_channel_asset_content_authorization_v219(${holdId}::uuid,${index}::integer) AS evidence`);
  if(!Array.isArray(values)||values.length!==1)return fail();const d=Object.getOwnPropertyDescriptor(values,'0');if(!d||!('value'in d))return fail();
  const v=row(copy(d.value),['evidence']).evidence;
  if(v?.kind==='unavailable'){
   const r=row(v,['version','kind','reason','holdId','authorization']);if(r.version!==1||r.holdId!==holdId||r.authorization!=='HOLD'||!['content_missing','content_mismatch','asset_unavailable'].includes(r.reason))return fail();return undefined;
  }
  const r=row(v,['version','kind','holdId','corpId','eventId','operationId','authorHash','origin','sourceSnapshotHash','attachmentIndex','attachmentKind','sourceRef','attachmentId','authorization','requiresTrustedTransactionVerification','assetHash']);
  if(r.version!==1||r.kind!=='authorized'||r.authorization!=='HOLD'||r.requiresTrustedTransactionVerification!==true||typeof r.operationId!=='string'||!uuid.test(r.operationId)||typeof r.assetHash!=='string'||!sha.test(r.assetHash)||tuple.some(k=>r[k]!==observation[k]))return fail();
  const bytes=await observer.read(bucket,observation);if(bytes.assetHash!==r.assetHash)return undefined;
  return Object.freeze({observation,bytes});
 }});
}
