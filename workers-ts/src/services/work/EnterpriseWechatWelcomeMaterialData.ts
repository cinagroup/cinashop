/** Bounded ordinary DB JSON. Driver allocation and Proxy traps are outside this boundary. */
export function materialInvalid():never {throw Error('welcome_material_protocol');}
export function materialCopy(v:unknown,depth=0,b={nodes:0,bytes:0}):any {
 if(++b.nodes>20000||depth>20||(b.bytes+=2)>262144)return materialInvalid();
 if(typeof v==='string') {if(v.length>65536||/[\u0000\ud800-\udfff]/u.test(v))return materialInvalid();b.bytes+=new TextEncoder().encode(JSON.stringify(v)).length;}
 else if(typeof v==='number'){if(!Number.isSafeInteger(v))return materialInvalid();b.bytes+=20;}
 else if(v===null||typeof v==='boolean')b.bytes+=5;
 else if(v&&typeof v==='object') {
  if(Array.isArray(v)) {if(Object.getPrototypeOf(v)!==Array.prototype||v.length>5000||Reflect.ownKeys(v).length!==v.length+1)return materialInvalid();return Object.freeze(Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!d.enumerable||!('value' in d))return materialInvalid();return materialCopy(d.value,depth+1,b);}));}
  if(![Object.prototype,null].includes(Object.getPrototypeOf(v)))return materialInvalid();const out:Record<string,unknown>=Object.create(null);
  for(const k of Reflect.ownKeys(v)){if(typeof k!=='string')return materialInvalid();materialCopy(k,depth+1,b);const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return materialInvalid();out[k]=materialCopy(d.value,depth+1,b);}return Object.freeze(out);
 }else return materialInvalid();
 if(b.bytes>262144)return materialInvalid();return v;
}
export function materialRow(v:unknown,keys:readonly string[]):Record<string,any>{if(!v||typeof v!=='object'||Array.isArray(v)||Reflect.ownKeys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))return materialInvalid();return v as Record<string,any>;}
export function materialCanonical(v:any):string {if(Array.isArray(v))return '['+v.map(materialCanonical).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+materialCanonical(v[k])).join(',')+'}';return JSON.stringify(v);}
export async function materialHash(s:string):Promise<string>{return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');}
export const materialUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export const materialSha=/^[0-9a-f]{64}$/u;
export function materialScope(r:Record<string,any>,holdId:string):void {if(r.version!==1||r.holdId!==holdId||typeof r.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/u.test(r.corpId)||!Number.isSafeInteger(r.eventId)||r.eventId<1||r.eventId>2147483647||r.authorization!=='HOLD'||r.requiresTrustedTransactionVerification!==true)return materialInvalid();}
