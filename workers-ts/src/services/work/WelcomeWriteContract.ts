/** Pure source candidate. The caller must obtain the filter from trusted live
 * server configuration and own the same-transaction authorization boundary. */
export type JSONValue=null|boolean|number|string|JSONValue[]|{[key:string]:JSONValue};
export interface TrustedWelcomeFilterPolicy {filterString(value:string):string}
export interface WelcomeWriteBody {readonly type:number;readonly content:string;readonly attachments:readonly JSONValue[]|Readonly<{[key:string]:JSONValue}>;readonly userids:readonly string[];readonly sort:number}
const invalid=(reason:string):never=>{throw Error(`welcome_body_${reason}`);};
// app/Request.php skips both scalars and whole subtrees under these keys.
const filterExcept=new Set(['menu_path','api_url','unique_auth','description','custom_form','product_detail_diy','member','product_category_diy']);
const own=(v:object,k:string):unknown=>{const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!('value'in d))return invalid('non_data');return d.value;};
/** Copy ordinary data without executing getters. The route owns its bounded
 * request policy; no attachment-count limit is imposed here. */
function copy(input:unknown):JSONValue{
 const active=new WeakSet<object>();
 function visit(x:unknown,depth:number,exempt:boolean):JSONValue{
  void depth;
  if(x===null||typeof x==='boolean')return x;
  if(typeof x==='string')return x;
  if(typeof x==='number'){if(!Number.isSafeInteger(x)&&!(exempt&&Number.isFinite(x)&&!Number.isInteger(x)))return invalid('number');return x;}
  if(!x||typeof x!=='object')return invalid('type');if(active.has(x))return invalid('cycle');active.add(x);
  if(Array.isArray(x)){if(Object.getPrototypeOf(x)!==Array.prototype||Reflect.ownKeys(x).length!==x.length+1)return invalid('array');const a:JSONValue[]=[];for(let i=0;i<x.length;i++)a.push(visit(own(x,String(i)),depth+1,exempt));active.delete(x);return a;}
  if(![Object.prototype,null].includes(Object.getPrototypeOf(x)))return invalid('object');const out:{[k:string]:JSONValue}=Object.create(null);for(const k of Reflect.ownKeys(x)){if(typeof k!=='string')return invalid('key');out[k]=visit(own(x,k),depth+1,exempt||filterExcept.has(k));}active.delete(x);return out;
 }
 return visit(input,0,false);
}
function isRecord(x:JSONValue):x is {[key:string]:JSONValue}{return x!==null&&typeof x==='object'&&!Array.isArray(x);}
/** PHP empty() on the JSON subset. Empty objects represent empty PHP arrays. */
function empty(x:JSONValue|undefined):boolean{return x===undefined||x===null||x===false||x===0||x===''||x==='0'||Array.isArray(x)&&x.length===0||typeof x==='object'&&x!==null&&!Array.isArray(x)&&Object.keys(x).length===0;}
function number(x:JSONValue,name:string):number{if(typeof x==='number'&&Number.isSafeInteger(x)&&x>=-2147483648&&x<=2147483647)return x;if(typeof x==='string'&&/^-?(?:0|[1-9][0-9]*)$/u.test(x)){const n=Number(x);if(Number.isSafeInteger(n)&&n>=-2147483648&&n<=2147483647)return n;}return invalid(name);}
function text(x:JSONValue,name:string):string{if(typeof x!=='string')return invalid(name);return x;}
function requireField(item:{[key:string]:JSONValue},group:string,field:string):void{const nested=item[group];if(!isRecord(nested)||empty(nested[field]))return invalid(`${group}_${field}`);}
function phpEncoded(v:JSONValue):JSONValue{if(Array.isArray(v))return v.map(phpEncoded);if(isRecord(v)){const keys=Object.keys(v);if(keys.every((k,i)=>k===String(i)))return keys.map(k=>phpEncoded(v[k]!));const out:{[k:string]:JSONValue}=Object.create(null);for(const k of keys)out[k]=phpEncoded(v[k]!);return out;}return v;}
function freeze<T>(x:T):T{if(x&&typeof x==='object'){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;}
/** Reads exactly the five fields requested by PHP postMore; unknown top-level
 * fields are ignored. The ordinary JSON subset remains an explicit limit. */
export function snapshotWelcomeWriteBody(body: unknown): (policy: TrustedWelcomeFilterPolicy) => WelcomeWriteBody {
 if (!body || typeof body !== 'object' || Array.isArray(body)
   || ![Object.prototype, null].includes(Object.getPrototypeOf(body))) return invalid('object');
 const defaults: Record<string, JSONValue> = {type: 0, content: '', attachments: [], userids: [], sort: 0};
 const snapshot: Record<string, JSONValue> = Object.create(null);
 for (const key of Object.keys(defaults)) {
  const value = Object.hasOwn(body, key) ? own(body, key) : undefined;
  snapshot[key] = value == null ? defaults[key]! : copy(value);
 }
 return policy => normalizeSnapshot(snapshot, policy);
}

function normalizeSnapshot(snap: Record<string, JSONValue>, policy: TrustedWelcomeFilterPolicy): WelcomeWriteBody {
 if(!policy||typeof policy.filterString!=='function')return invalid('filter_unavailable');
 function filter(v:JSONValue,key?:string):JSONValue{if(key!==undefined&&filterExcept.has(key))return v;if(typeof v==='string'){const r=policy.filterString(v);if(typeof r!=='string')return invalid('filter_result');return r;}if(Array.isArray(v))return v.map(item=>filter(item));if(isRecord(v)){const out:{[key:string]:JSONValue}=Object.create(null);for(const k of Object.keys(v))out[k]=filter(v[k]!,k);return out;}if(v===null||typeof v==='number')return v;return invalid('framework_coercion');}
 const out:{[key:string]:JSONValue}=Object.create(null);for(const k of Object.keys(snap))out[k]=filter(snap[k]!,k);
 const typ=number(out.type!,'type'),sort=number(out.sort!,'sort'),content=text(out.content!,'content');if(typ< -32768||typ>32767)return invalid('type_storage');const a=phpEncoded(out.attachments!),u=out.userids!;if(!Array.isArray(a)&&!isRecord(a))return invalid('array_coercion');const attachments=a;const userids=Array.isArray(u)?u:isRecord(u)?Object.values(u):typeof u==='string'||typeof u==='number'?[u]:invalid('array_coercion');if(empty(content))return invalid('content_required');if(new TextEncoder().encode(content).length>3000)return invalid('content_length');
 if(typ===1&&empty(userids))return invalid('members_required');for(const id of userids)if(typeof id!=='string'||Array.from(id).length>64||id.includes('\0'))return invalid('userid');
 for(const item of Object.values(attachments)){if(Array.isArray(item))continue;if(!isRecord(item))return invalid('attachment');switch(item.msgtype){case 'image':requireField(item,'image','pic_url');break;case 'link':requireField(item,'link','title');requireField(item,'link','url');break;case 'miniprogram':for(const k of ['title','appid','page','pic_url'])requireField(item,'miniprogram',k);break;case 'video':requireField(item,'video','url');break;case 'file':requireField(item,'file','url');break;}}
 return freeze({type:typ,content,attachments,userids:userids as string[],sort});
}

export function normalizeWelcomeWriteBody(body:unknown,policy:TrustedWelcomeFilterPolicy):WelcomeWriteBody {
 return snapshotWelcomeWriteBody(body)(policy);
}
