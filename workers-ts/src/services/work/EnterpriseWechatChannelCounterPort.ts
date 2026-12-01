import {sql} from 'drizzle-orm';
import type {DbClient} from '@/lib/di';
/** HOLD counter observation only. Caller must provide the very same trusted
 * physical transaction that owns the lane claim and subsequent finish. */
export type CounterResult = Readonly<{kind:'held';reason:'projection_source_unavailable'|'channel_source_unavailable';holdId:string;authorization:'HOLD'} | {kind:'recorded'|'replay';holdId:string;eventId:number;channelId:number;authorization:'HOLD'}>;
type Row=Record<string,unknown>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
function invalid():never{throw Error('channel_counter_protocol');}
function record(value:unknown,keys:readonly string[]):Row{
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value))||Reflect.ownKeys(value).length!==keys.length)return invalid();
 const out:Row=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(value,k);if(!d||!d.enumerable||!('value'in d))return invalid();out[k]=d.value;}return Object.freeze(out);
}
function id(x:unknown):string{if(typeof x!=='string'||!uuid.test(x))return invalid();return x;}
function positive(x:unknown):number{if(typeof x!=='number'||!Number.isSafeInteger(x)||x<1||x>2147483647)return invalid();return x;}
export async function countChannelForProjection(tx:Pick<DbClient,'execute'>,reference:unknown):Promise<CounterResult>{
 if(!tx||typeof tx.execute!=='function')return invalid();const v=record(reference,['holdId','eventId','channelId']);
 const holdId=id(v.holdId),eventId=positive(v.eventId),channelId=positive(v.channelId);
 const rows=await tx.execute<{evidence:unknown}>(sql`SELECT public.wcb_channel_count_candidate_v1(${holdId}::uuid) AS evidence`);
 if(!Array.isArray(rows)||rows.length!==1)return invalid();const i=Object.getOwnPropertyDescriptor(rows,'0');
 if(!i||!('value'in i)||!i.value||typeof i.value!=='object')return invalid();const d=Object.getOwnPropertyDescriptor(i.value,'evidence');if(!d||!d.enumerable||!('value'in d)||!d.value||typeof d.value!=='object')return invalid();
 const kind=Object.getOwnPropertyDescriptor(d.value,'kind');if(!kind||!kind.enumerable||!('value'in kind))return invalid();
 if(kind.value==='held'){
  const r=record(d.value,['version','kind','reason','holdId','authorization']);if(r.version!==1||r.holdId!==holdId||r.authorization!=='HOLD'||(r.reason!=='projection_source_unavailable'&&r.reason!=='channel_source_unavailable'))return invalid();
  return Object.freeze({kind:'held',reason:r.reason,holdId,authorization:'HOLD'});
 }
 if(kind.value!=='recorded'&&kind.value!=='replay')return invalid();
 const r=record(d.value,['version','kind','holdId','eventId','channelId','authorization']);if(r.version!==1||r.holdId!==holdId||r.eventId!==eventId||r.channelId!==channelId||r.authorization!=='HOLD')return invalid();
 return Object.freeze({kind:kind.value,holdId,eventId,channelId,authorization:'HOLD'});
}
