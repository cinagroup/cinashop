import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import {createContentBoundAssetReader} from './EnterpriseWechatAssetContent';
import {decodeWelcomeMediaObservations,type MediaObservations} from './EnterpriseWechatMediaLifecyclePorts';
import {materialCopy as copy,materialRow as row,materialCanonical as canonical,materialUuid as uuid,materialSha as sha} from './EnterpriseWechatWelcomeMaterialData';
export type MediaContentServer=Readonly<{ASSETS_BUCKET:Pick<R2Bucket,'get'>;assetOrigin:string}>;
type Observed=Extract<MediaObservations,{kind:'observed'}>;
type Proof=Readonly<{media:MediaObservations;assets:readonly Readonly<{index:number;assetHash:string}>[]}>;
function fail():never{throw Error('media_content_invalid');}
async function proof(tx:Pick<DbClient,'execute'>,holdId:string):Promise<Proof>{
 const values=await tx.execute<{evidence:unknown}>(sql`SELECT public.wcb_channel_media_content_proof_v219(${holdId}::uuid) AS evidence`);
 if(!Array.isArray(values)||values.length!==1)return fail();const d=Object.getOwnPropertyDescriptor(values,'0');if(!d||!('value'in d))return fail();const v=row(copy(d.value),['evidence']).evidence;
 if(v?.kind==='unavailable')return Object.freeze({media:decodeWelcomeMediaObservations(v,holdId),assets:Object.freeze([])});
 const r=row(v,['version','kind','holdId','corpId','eventId','authorHash','origin','sourceSnapshotHash','credentialGeneration','dbNow','entries','authorization','requiresTrustedTransactionVerification','assets']);
 const {assets,...rest}=r,media=decodeWelcomeMediaObservations(rest,holdId);
 if(media.kind!=='observed'||!Array.isArray(assets)||assets.length!==media.entries.length)return fail();
 const approved=assets.map((a,i)=>{const e=row(a,['index','assetHash']);if(e.index!==media.entries[i]!.index||typeof e.assetHash!=='string'||!sha.test(e.assetHash))return fail();return Object.freeze({index:e.index as number,assetHash:e.assetHash as string});});
 return Object.freeze({media,assets:Object.freeze(approved)});
}
function unavailable(m:MediaObservations):MediaObservations{return Object.freeze({version:1,kind:'unavailable',holdId:m.holdId,corpId:m.corpId,eventId:m.eventId,reason:'media_uncommissioned',authorization:'HOLD',requiresTrustedTransactionVerification:true});}
/** Reuse requires server-read current bytes matching the immutable approved
 * content and ledger source. Final DB recapture closes detectable source/time
 * drift, not cross-service atomicity or later R2 writes. Never uploads. */
export async function readWelcomeMediaContent(tx:Pick<DbClient,'execute'>,holdId:string,server:MediaContentServer):Promise<MediaObservations>{
 if(!tx||typeof tx.execute!=='function'||typeof holdId!=='string'||!uuid.test(holdId)||!server||!server.ASSETS_BUCKET)return fail();
 const reader=createContentBoundAssetReader(server.assetOrigin),first=await proof(tx,holdId);if(first.media.kind==='unavailable')return first.media;const m=first.media;
 for(let i=0;i<m.entries.length;i++){
  const entry=m.entries[i]!,asset=await reader.read(tx,server.ASSETS_BUCKET,holdId,entry.index);if(!asset)return unavailable(m);const o=asset.observation;
  if(o.holdId!==m.holdId||o.corpId!==m.corpId||o.eventId!==m.eventId||o.authorHash!==m.authorHash||o.origin!==m.origin||o.sourceSnapshotHash!==m.sourceSnapshotHash||o.attachmentKind!==entry.kind||o.sourceRef!==entry.sourceRef||asset.bytes.assetHash!==first.assets[i]!.assetHash)return unavailable(m);
 }
 const last=await proof(tx,holdId);if(last.media.kind!=='observed')return unavailable(m);const latest=last.media;
 const identity=(v:Observed)=>{const {dbNow:ignored,...rest}=v;void ignored;return rest;};
 if(latest.dbNow<m.dbNow||canonical(identity(latest))!==canonical(identity(m))||canonical(last.assets)!==canonical(first.assets)||latest.entries.some(e=>e.expiresAt<=latest.dbNow))return unavailable(m);
 return latest;
}
