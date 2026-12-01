import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';

type Candidate=Readonly<{id:number;type:number;sort:number;createTime:number;memberMatch:boolean;caseVariant:false;ownerCorp:string;ownerRevision:number;ownerDigest:string;actualDigest:string}>;
type Selected=Candidate & Readonly<{content:string|null;attachmentsText:string|null}>;
type Base=Readonly<{version:1;holdId:string;corpId:string;eventId:number;authorization:'HOLD';requiresTrustedTransactionVerification:true}>;
export type InheritedSelection=Base & (Readonly<{kind:'unavailable';reason:'source_held'|'not_inherited'|'member_unavailable'|'inventory_limit'|'candidate_unproven'|'rank_tie'|'selected_size'}>|Readonly<{kind:'observed';origin:'inherited';sourceSnapshotHash:string;snapshotText:string;authorHash:string;memberUserId:string;branch:'member'|'default'|'none';inventory:readonly Candidate[];selected:Selected|null}>);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u, sha=/^[0-9a-f]{64}$/u;
const base=['version','kind','holdId','corpId','eventId','authorization','requiresTrustedTransactionVerification'];
const ck=['id','type','sort','createTime','memberMatch','caseVariant','ownerCorp','ownerRevision','ownerDigest','actualDigest'];
function fail():never{throw Error('inherited_selection_protocol');}
function object(x:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!x||typeof x!=='object'||Array.isArray(x)||![Object.prototype,null].includes(Object.getPrototypeOf(x))||Reflect.ownKeys(x).length!==keys.length)return fail();
 const out:Record<string,unknown>=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(x,k);if(!d||!d.enumerable||!('value' in d))return fail();out[k]=d.value;}return out;
}
function integer(x:unknown,min:number,max=2147483647):x is number{return typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;}
function candidate(x:unknown,corp:string,selected=false):Candidate|Selected{
 const o=object(x,selected?[...ck,'content','attachmentsText']:ck);
 if(!integer(o.id,1)||!integer(o.type,-32768,32767)||!integer(o.sort,-2147483648)||!integer(o.createTime,-2147483648)||typeof o.memberMatch!=='boolean'||o.caseVariant!==false||o.ownerCorp!==corp||!integer(o.ownerRevision,1)||typeof o.ownerDigest!=='string'||!sha.test(o.ownerDigest)||o.actualDigest!==o.ownerDigest)return fail();
 if(selected&&(!(o.content===null||typeof o.content==='string')||!(o.attachmentsText===null||typeof o.attachmentsText==='string')||new TextEncoder().encode(String(o.content??'')+String(o.attachmentsText??'')).length>65536))return fail();
 return Object.freeze(o) as unknown as Candidate|Selected;
}
/** HOLD-only source observation; caller must bind receipt and commission the physical transaction and all writers. */
export async function readInheritedWelcomeSelection(tx:Pick<DbClient,'execute'>,holdId:string):Promise<InheritedSelection>{
 if(!tx||typeof tx.execute!=='function'||typeof holdId!=='string'||!uuid.test(holdId))return fail();
 const rows=await tx.execute<{evidence:unknown}>(sql`SELECT public.wcb_channel_inherited_selection_candidate_v1(${holdId}::uuid) AS evidence`);
 if(!Array.isArray(rows)||rows.length!==1)return fail();const row=Object.getOwnPropertyDescriptor(rows,'0');if(!row||!('value'in row)||!row.value||typeof row.value!=='object')return fail();const e=Object.getOwnPropertyDescriptor(row.value,'evidence');if(!e||!e.enumerable||!('value'in e))return fail();
 if(!e.value||typeof e.value!=='object')return fail();const kd=Object.getOwnPropertyDescriptor(e.value,'kind');if(!kd||!kd.enumerable||!('value'in kd))return fail();
 const keys=kd.value==='unavailable'?[...base,'reason']:kd.value==='observed'?[...base,'origin','sourceSnapshotHash','snapshotText','authorHash','memberUserId','branch','inventory','selected']:fail();const o=object(e.value,keys);
 if(o.version!==1||o.holdId!==holdId||typeof o.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(o.corpId)||!integer(o.eventId,1)||o.authorization!=='HOLD'||o.requiresTrustedTransactionVerification!==true)return fail();
 if(o.kind==='unavailable'){if(!['source_held','not_inherited','member_unavailable','inventory_limit','candidate_unproven','rank_tie','selected_size'].includes(o.reason as string))return fail();return Object.freeze(o) as unknown as InheritedSelection;}
 if(o.origin!=='inherited'||typeof o.sourceSnapshotHash!=='string'||!sha.test(o.sourceSnapshotHash)||typeof o.snapshotText!=='string'||new TextEncoder().encode(o.snapshotText).length>262144||typeof o.authorHash!=='string'||!sha.test(o.authorHash)||typeof o.memberUserId!=='string'||o.memberUserId.length<1||o.memberUserId.length>64||o.memberUserId==='0'||!['member','default','none'].includes(o.branch as string)||!Array.isArray(o.inventory)||Object.getPrototypeOf(o.inventory)!==Array.prototype||o.inventory.length>256||Reflect.ownKeys(o.inventory).length!==o.inventory.length+1)return fail();
 const inv:Candidate[]=[];for(let i=0;i<o.inventory.length;i++){const d=Object.getOwnPropertyDescriptor(o.inventory,String(i));if(!d||!d.enumerable||!('value'in d))return fail();const c=candidate(d.value,o.corpId) as Candidate;if(inv.length&&inv[inv.length-1]!.id>=c.id)return fail();inv.push(c);}
 let chosen:Selected|null=null;if(o.selected!==null){chosen=candidate(o.selected,o.corpId,true) as Selected;const match=inv.find(c=>c.id===chosen!.id);if(!match||ck.some(k=>match[k as keyof Candidate]!==chosen![k as keyof Candidate]))return fail();}
 const members=inv.filter(c=>c.memberMatch);const pool=members.length?members:inv;if((members.length?'member':inv.length?'default':'none')!==o.branch)return fail();
 if(pool.some(c=>!c.memberMatch&&c.type!==0))return fail();
 if(pool.length){if(!chosen)return fail();const top=[...pool].sort((a,b)=>b.sort-a.sort||b.createTime-a.createTime);if(top[0]!.id!==chosen.id||(top.length>1&&top[0]!.sort===top[1]!.sort&&top[0]!.createTime===top[1]!.createTime))return fail();}else if(chosen)return fail();
 // PG jsonb::text is not reconstructed with JS stringify. Parse the exact DB
 // bytes and bind every full candidate and selected raw text before hashing.
 let parsed:unknown;try{parsed=JSON.parse(o.snapshotText as string);}catch{return fail();}
 const snap=object(parsed,['version','origin','holdId','corpId','eventId','memberUserId','authorHash','branch','inventory','selected']);
 for(const k of ['version','origin','holdId','corpId','eventId','memberUserId','authorHash','branch'])if(snap[k]!==o[k])return fail();
 if(!Array.isArray(snap.inventory)||snap.inventory.length!==inv.length)return fail();
 const full:Selected[]=[];for(let i=0;i<inv.length;i++){const raw=object(snap.inventory[i],[...ck,'content','attachmentsText','oversize']);if(raw.oversize!==false)return fail();delete raw.oversize;const c2=candidate(raw,o.corpId as string,true) as Selected;if(ck.some(k=>c2[k as keyof Candidate]!==inv[i]![k as keyof Candidate]))return fail();full.push(c2);}
 if(chosen){const raw=object(snap.selected,[...ck,'content','attachmentsText','oversize']);if(raw.oversize!==false)return fail();delete raw.oversize;const c2=candidate(raw,o.corpId as string,true) as Selected;const fullSelected=full.find(c=>c.id===chosen!.id);if(!fullSelected||[...ck,'content','attachmentsText'].some(k=>c2[k as keyof Selected]!==chosen![k as keyof Selected]||c2[k as keyof Selected]!==fullSelected[k as keyof Selected]))return fail();}else if(snap.selected!==null)return fail();
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(o.snapshotText as string));const actual=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');if(actual!==o.sourceSnapshotHash)return fail();
 o.inventory=Object.freeze(inv);o.selected=chosen;return Object.freeze(o) as unknown as InheritedSelection;
}
