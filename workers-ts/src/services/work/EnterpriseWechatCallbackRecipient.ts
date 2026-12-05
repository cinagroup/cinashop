import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
type Base=Readonly<{version:1;holdId:string;corpId:string;eventId:number;authorization:'HOLD';requiresTrustedTransactionVerification:true}>;
export type CallbackRecipient=Base & (Readonly<{kind:'resolved';clientId:number;externalUserId:string;memberUserId:string}>|Readonly<{kind:'unavailable';reason:'source_held'|'client_unavailable'}>);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
function invalid():never{throw Error('callback_recipient_protocol');}
/** Same caller-supplied transaction as retained reader and intent store. The
 * actual connection, role, all-writer fences and commit are not proven here. */
export async function resolveCallbackRecipient(tx:Pick<DbClient,'execute'>,holdId:string):Promise<CallbackRecipient>{
 if(!tx||typeof tx.execute!=='function'||typeof holdId!=='string'||!uuid.test(holdId))return invalid();
 const rows=await tx.execute<{evidence:unknown}>(sql`SELECT public.wcb_channel_recipient_candidate_v1(${holdId}::uuid) AS evidence`);
 if(!Array.isArray(rows)||rows.length!==1)return invalid();
 const row=Object.getOwnPropertyDescriptor(rows,'0');if(!row||!('value'in row)||!row.value||typeof row.value!=='object')return invalid();
 const desc=Object.getOwnPropertyDescriptor(row.value,'evidence');if(!desc||!('value'in desc))return invalid();
 const value=desc.value;if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return invalid();
 const kind=Object.getOwnPropertyDescriptor(value,'kind');if(!kind||!kind.enumerable||!('value'in kind))return invalid();
 const base=['version','kind','holdId','corpId','eventId','authorization','requiresTrustedTransactionVerification'];
 const keys=kind.value==='resolved'?[...base,'clientId','externalUserId','memberUserId']:kind.value==='unavailable'?[...base,'reason']:invalid();
 if(Reflect.ownKeys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))return invalid();
 const copy:Record<string,unknown>=Object.create(null);
 for(const key of keys){const d=Object.getOwnPropertyDescriptor(value,key);if(!d||!d.enumerable||!('value'in d))return invalid();copy[key]=d.value;}
 const positive=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=2147483647;
 if(copy.version!==1||copy.holdId!==holdId||typeof copy.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(copy.corpId)
  ||!positive(copy.eventId)||copy.authorization!=='HOLD'||copy.requiresTrustedTransactionVerification!==true)return invalid();
 if(copy.kind==='resolved'){
  if(!positive(copy.clientId)||typeof copy.externalUserId!=='string'||!/^[A-Za-z0-9_@.-]{1,64}$/u.test(copy.externalUserId)
   ||typeof copy.memberUserId!=='string'||!/^[a-z0-9][a-z0-9_@.-]{0,63}$/u.test(copy.memberUserId))return invalid();
 }else if(copy.kind!=='unavailable'||(copy.reason!=='source_held'&&copy.reason!=='client_unavailable'))return invalid();
 return Object.freeze(copy as unknown as CallbackRecipient);
}
