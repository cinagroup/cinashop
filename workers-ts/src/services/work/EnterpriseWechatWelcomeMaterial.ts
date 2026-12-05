import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
import {normalizeChannelCodeAuthor,normalizeChannelCodeWelcome,type ChannelCodeWelcomeAttachment} from './EnterpriseWechatChannelCodeContract';
import type {SelectedInheritedWelcome,WelcomeMediaMapping} from './EnterpriseWechatChannelWelcomeCompiler';
import {normalizeEnterpriseWechatWelcomeAttachments,type EnterpriseWechatWelcomeAttachment} from './EnterpriseWechatWelcomeProtocol';
import {readInheritedWelcomeSelection} from './EnterpriseWechatInheritedSelection';
import {readWelcomeMediaContent,type MediaContentServer} from './EnterpriseWechatMediaContent';
import {materialInvalid as invalid,materialCopy as copy,materialRow as row,materialCanonical as canonical,materialHash as hash,materialScope as scope,materialUuid as uuid,materialSha as sha} from './EnterpriseWechatWelcomeMaterialData';
type Base=Readonly<{version:1;holdId:string;corpId:string;eventId:number;authorization:'HOLD';requiresTrustedTransactionVerification:true}>;
export type WelcomeMaterial=Base & (Readonly<{kind:'ready';authorHash:string;inherited:SelectedInheritedWelcome|null;media:readonly WelcomeMediaMapping[]}>|Readonly<{kind:'unavailable';reason:'source_held'|'inherited_unavailable'|'inherited_invalid'|'media_unavailable'|'media_mismatch'}>);
/** Fixed server readers: no caller-selected row, URL, bytes or media ID. Never
 * uploads. HOLD results do not establish ownership, inventory completeness,
 * physical transaction/all-writer fencing or credential authority. */
export async function readWelcomeMaterial(tx:Pick<DbClient,'execute'>,holdId:string,server?:MediaContentServer):Promise<WelcomeMaterial>{
 if(!tx||typeof tx.execute!=='function'||typeof holdId!=='string'||!uuid.test(holdId))return invalid();
 const rows=await tx.execute<{evidence:unknown}>(sql`SELECT public.wcb_channel_welcome_author_candidate_v1(${holdId}::uuid) AS evidence`);
 if(!Array.isArray(rows)||rows.length!==1)return invalid();const rd=Object.getOwnPropertyDescriptor(rows,'0');if(!rd||!('value'in rd)||!rd.value||typeof rd.value!=='object')return invalid();const ed=Object.getOwnPropertyDescriptor(rd.value,'evidence');if(!ed||!ed.enumerable||!('value'in ed))return invalid();
 const value=copy(ed.value),base=['version','kind','holdId','corpId','eventId','authorization','requiresTrustedTransactionVerification'];
 const r=row(value,value?.kind==='observed'?[...base,'authorHash','authorText']:[...base,'reason']);scope(r,holdId);
 const common={version:1 as const,holdId,corpId:r.corpId as string,eventId:r.eventId as number,authorization:'HOLD' as const,requiresTrustedTransactionVerification:true as const};
 const unavailable=(reason:Extract<WelcomeMaterial,{kind:'unavailable'}>['reason']):WelcomeMaterial=>Object.freeze({...common,kind:'unavailable',reason});
 if(r.kind==='unavailable'){if(r.reason!=='source_held')return invalid();return unavailable('source_held');}
 if(r.kind!=='observed'||typeof r.authorHash!=='string'||!sha.test(r.authorHash)||typeof r.authorText!=='string'||new TextEncoder().encode(r.authorText).length>65536)return invalid();
 let envelope:Record<string,any>;try{envelope=row(copy(JSON.parse(r.authorText)),['version','author']);}catch{return invalid();}
 if(envelope.version!==1||canonical(envelope)!==r.authorText||await hash(r.authorText)!==r.authorHash)return invalid();
 const author=normalizeChannelCodeAuthor(envelope.author);if(canonical(author)!==canonical(envelope.author))return invalid();
 let raw:readonly ChannelCodeWelcomeAttachment[],inherited:SelectedInheritedWelcome|null=null,sourceSnapshotHash=r.authorHash,origin:'inline'|'inherited'='inline',content='';
 if(author.welcome_type===0){const w=normalizeChannelCodeWelcome(author.welcome_words,0);if(Array.isArray(w))return invalid();raw=w.attachments;}
 else {
  const selected=await readInheritedWelcomeSelection(tx,holdId);
  if(selected.holdId!==holdId||selected.corpId!==r.corpId||selected.eventId!==r.eventId||selected.authorization!=='HOLD'||selected.requiresTrustedTransactionVerification!==true)return invalid();
  if(selected.kind==='unavailable')return unavailable('inherited_unavailable');
  if(selected.authorHash!==r.authorHash||selected.origin!=='inherited')return invalid();
  origin='inherited';sourceSnapshotHash=selected.sourceSnapshotHash;
  if(selected.branch==='none'){if(selected.selected!==null)return invalid();raw=[];}
  else {
   if(selected.selected===null)return invalid();content=selected.selected.content??'';
   try {const parsed=selected.selected.attachmentsText===null?null:copy(JSON.parse(selected.selected.attachmentsText));const w=normalizeChannelCodeWelcome({text:{content:''},attachments:parsed??[]},1);if(Array.isArray(w))return invalid();raw=w.attachments;}catch{return unavailable('inherited_invalid');}
  }
 }
 const needs=raw.flatMap((a,index)=>a.msgtype==='link'?[]:[{index,kind:a.msgtype,sourceRef:a.msgtype==='image'?a.image.pic_url:a.msgtype==='miniprogram'?a.miniprogram.pic_url:a.msgtype==='video'?a.video.url:a.file.url}]);
 const media:WelcomeMediaMapping[]=[];const ids=new Map<number,string>();
 if(needs.length){
  if(!server)return unavailable('media_unavailable');
  const observed=await readWelcomeMediaContent(tx,holdId,server);
  if(observed.holdId!==holdId||observed.corpId!==r.corpId||observed.eventId!==r.eventId||observed.authorization!=='HOLD'||observed.requiresTrustedTransactionVerification!==true)return invalid();
  if(observed.kind==='unavailable')return unavailable('media_unavailable');
  if(observed.authorHash!==r.authorHash||observed.origin!==origin||observed.sourceSnapshotHash!==sourceSnapshotHash||observed.entries.length!==needs.length)return unavailable('media_mismatch');
  const pending=new Map(needs.map(n=>[n.index,n]));
  for(const e of observed.entries){const n=pending.get(e.index);if(!n||n.kind!==e.kind||n.sourceRef!==e.sourceRef||e.expiresAt<=observed.dbNow)return unavailable('media_mismatch');pending.delete(e.index);ids.set(e.index,e.mediaId);media.push({index:e.index,kind:e.kind,sourceRef:origin==='inline'?n.sourceRef:e.mediaId,mediaId:e.mediaId});}
  if(pending.size)return unavailable('media_mismatch');
 }
 if(origin==='inherited'){
  const materialized=raw.map((a,index):EnterpriseWechatWelcomeAttachment=>{
   if(a.msgtype==='link')return {msgtype:'link',link:{...a.link}};
   const id=ids.get(index);if(!id)return invalid();
   if(a.msgtype==='image')return {msgtype:'image',image:{media_id:id}};
   if(a.msgtype==='video')return {msgtype:'video',video:{media_id:id}};
   if(a.msgtype==='file')return {msgtype:'file',file:{media_id:id}};
   return {msgtype:'miniprogram',miniprogram:{title:a.miniprogram.title,appid:a.miniprogram.appid,page:a.miniprogram.page,pic_media_id:id}};
  });
  try{inherited={content,attachments:normalizeEnterpriseWechatWelcomeAttachments(materialized)};}catch{return unavailable('inherited_invalid');}
 }
 const freeze=(v:any):void=>{if(v&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}};freeze(media);freeze(inherited);
 return Object.freeze({...common,kind:'ready',authorHash:r.authorHash,inherited,media});
}
