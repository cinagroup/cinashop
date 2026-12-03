import {sql} from 'drizzle-orm';
import {lockWelcomeConfigTable} from './WelcomeRecoveryScope';
import type {Container,DbClient} from '@/lib/di';
import {normalizeConfigScalar} from '@/utils/config';

/** An integration must supply a reviewed implementation of PHP sys_config decoding,
 * Base64+PCRE/filter_var/parse_url and failure behavior. This is not a browser
 * RegExp and an implementation or digest is not evidence of its authority. */
export interface TrustedCompatibilityFilter {
 readonly compile: (source:Readonly<{data:Readonly<ConfigValue>;type:Readonly<ConfigValue>}>) => Readonly<{filterString:(value:string)=>string}>;
}
export interface ConfigValue {readonly exists:boolean;readonly value:string}
const keys=['wechat_work_corpid','param_filter_data','param_filter_type'] as const;
type Name=typeof keys[number];
const observed=new WeakMap<object,Readonly<Record<Name,Readonly<ConfigValue>>>>();
const fail=():never=>{throw Error('welcome_config_observation_invalid');};
function own(v:unknown):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();
 const o:Record<string,unknown>=Object.create(null);
 for(const k of Reflect.ownKeys(v)){if(typeof k!=='string')return fail();const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return fail();o[k]=d.value;}
 return o;
}
function exact(v:unknown,keys:readonly string[]):Record<string,unknown>{const o=own(v);if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return fail();return o;}
function copy(v:unknown):Readonly<Record<Name,Readonly<ConfigValue>>>{
 const o=exact(v,keys);const result={} as Record<Name,Readonly<ConfigValue>>;
 for(const k of keys){const x=exact(o[k],['exists','value']);if(typeof x.exists!=='boolean'||typeof x.value!=='string'||(!x.exists&&x.value!==''))return fail();result[k]=Object.freeze({exists:x.exists,value:x.value});}
 return Object.freeze(result);
}
export type WelcomeConfigObservation = Readonly<{
 kind:'observed';corpId:string;scopeKey:string;filter:'not_commissioned';
 authorization:'HOLD';requiresTrustedTransactionVerification:true;
}>;
/** Reads fixed real DAO keys once without the general CONFIG_KV cache. This is a
 * server observation, not tenant authorization, transaction isolation or a lock. */
export async function observeWelcomeAssembly(container:Pick<Container,'systemConfigDao'>):Promise<WelcomeConfigObservation>{
 const dao=container.systemConfigDao;
 if(!dao||typeof dao.getValuesWithPresence!=='function')return fail();
 const raw=copy(await dao.getValuesWithPresence([...keys]));
 const corpId=normalizeConfigScalar(raw.wechat_work_corpid.value);
 if(!raw.wechat_work_corpid.exists||!/^[A-Za-z0-9_-]{1,18}$/u.test(corpId))return fail();
 const text=JSON.stringify(['welcome-context-v1',corpId,...keys.map(k=>[k,raw[k].exists,raw[k].value])]);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 const scopeKey=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 const o=Object.freeze({kind:'observed' as const,corpId,scopeKey,filter:'not_commissioned' as const,authorization:'HOLD' as const,requiresTrustedTransactionVerification:true as const});
 observed.set(o,raw);return o;
}
/** Compile only from a genuine observation, not caller-provided config strings.
 * Result remains an uncommissioned compatibility port and cannot by itself
 * authorize a gateway call; compile must be deterministic with no mutable config. */
export function prepareObservedFilter(observation:WelcomeConfigObservation,engine:TrustedCompatibilityFilter):Readonly<{filterString:(value:string)=>string}>{
 const s=observed.get(observation);if(!s||!engine||typeof engine.compile!=='function')return fail();
 const compiled=engine.compile(Object.freeze({data:s.param_filter_data,type:s.param_filter_type}));
 if(!compiled||typeof compiled.filterString!=='function')return fail();
 const method=compiled.filterString.bind(compiled);
 return Object.freeze({filterString(value:string):string{if(typeof value!=='string')return fail();const result=method(value);if(typeof result!=='string')return fail();return result;}});
}
/** Equality only detects an observed change, not absence of concurrent changes,
 * tenant authority, or physical same-transaction provenance. */
export function sameObservedConfiguration(a:WelcomeConfigObservation,b:WelcomeConfigObservation):boolean{
 const x=observed.get(a),y=observed.get(b);if(!x||!y)return fail();
 return keys.every(k=>x[k].exists===y[k].exists&&x[k].value===y[k].value);
}
/** The brand detects accidental mixing of observations, not authority. */
export function isWelcomeConfigObservation(value:unknown):value is WelcomeConfigObservation {
 return typeof value==='object'&&value!==null&&observed.has(value);
}

/** Compare the raw key presence and values under the transaction's table lock.
 * A selected duplicate cannot resolve ambiguity in the legacy unordered lookup.
 * The gateway must keep this transaction open through the effect or receipt. */
export async function assertLockedWelcomeConfiguration(tx:DbClient, scope:WelcomeConfigObservation):Promise<void> {
 const expected = observed.get(scope);
 if (!expected) return fail();
 await lockWelcomeConfigTable(tx);
 const rows = await tx.execute<{name:string; store:number; value:string|null}>(sql`SELECT menu_name AS name, is_store AS store,
   CASE WHEN pg_catalog.octet_length(value) <= 20000 THEN value ELSE NULL END AS value
   FROM ONLY public.system_config
   WHERE menu_name IN ('wechat_work_corpid', 'param_filter_data', 'param_filter_type')
   LIMIT 4`);
 // Three keys can have at most three unambiguous rows. The extra row detects
 // overflow regardless of the order PostgreSQL returns.
 if (!Array.isArray(rows) || rows.length > keys.length) return fail();
 const seen = new Set<string>();
 for (const row of rows) {
  const {name, store, value} = exact(row, ['name','store','value']);
  if (typeof name !== 'string' || !Object.hasOwn(expected, name) || seen.has(name) || store !== 0) return fail();
  const observation = expected[name as Name];
  if (!observation.exists || observation.value !== value) return fail();
  seen.add(name);
 }
 if (keys.some(key => expected[key].exists !== seen.has(key))) return fail();
}
