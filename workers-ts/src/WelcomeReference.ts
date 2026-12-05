/** Offline reference for source-observable welcome decisions, not authorization.
 * Candidate inventory, eligibility and memberMatch are caller observations, not
 * proof of membership, tenant scope, actual PHP SQL filtering or completeness. */
export type Candidate=Readonly<{id:number;type:number;sort:number;createTime:number;memberMatch:boolean;eligible:boolean;content:string;attachments:readonly unknown[]}>;
export type Selection=Readonly<{kind:'selected';branch:'member'|'default';candidate:Candidate}|{kind:'none'}|{kind:'ambiguous';branch:'member'|'default';ids:readonly number[]}|{kind:'unavailable';reason:'incomplete_inventory'|'php_default_filter_unverified'|'invalid_candidate'}>;
const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=2147483647;
const integer=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x);
function row(x:unknown):x is Record<string,unknown>{return !!x&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));}
function clone(x:unknown):unknown{if(x===null||typeof x==='boolean'||typeof x==='string'||typeof x==='number'&&Number.isSafeInteger(x))return x;if(Array.isArray(x)){if(Object.getPrototypeOf(x)!==Array.prototype||Reflect.ownKeys(x).length!==x.length+1)throw Error('invalid fixture');return Object.freeze(Array.from({length:x.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(x,String(i));if(!d||!d.enumerable||!('value'in d))throw Error('invalid fixture');return clone(d.value);}));}if(!row(x))throw Error('invalid fixture');const o:Record<string,unknown>=Object.create(null);for(const k of Reflect.ownKeys(x)){if(typeof k!=='string')throw Error('invalid fixture');const d=Object.getOwnPropertyDescriptor(x,k);if(!d||!d.enumerable||!('value'in d))throw Error('invalid fixture');o[k]=clone(d.value);}return Object.freeze(o);}
/** PHP requests member association then type=0; its DAO's encoded search
 * helper means default type filtering is not asserted unless independently
 * verified. PHP has no tertiary ID sort. 0190 does add ID DESC. */
export function chooseWelcome(input:Readonly<{mode:'php-requested'|'0190';memberId:string;complete:boolean;defaultTypeFilterVerified:boolean;candidates:readonly Candidate[]}>):Selection{
 let v:typeof input;try{v=clone(input) as typeof input;}catch{return Object.freeze({kind:'unavailable',reason:'invalid_candidate'});}
 if(!v||!['php-requested','0190'].includes(v.mode)||typeof v.memberId!=='string'||typeof v.complete!=='boolean'||typeof v.defaultTypeFilterVerified!=='boolean'||!Array.isArray(v.candidates))return Object.freeze({kind:'unavailable',reason:'invalid_candidate'});
 if(!v.complete)return Object.freeze({kind:'unavailable',reason:'incomplete_inventory'});
 const seen=new Set<number>();for(const c of v.candidates){if(!row(c)||!positive(c.id)||seen.has(c.id)||!integer(c.type)||!integer(c.sort)||!integer(c.createTime)||typeof c.memberMatch!=='boolean'||typeof c.eligible!=='boolean'||typeof c.content!=='string'||!Array.isArray(c.attachments))return Object.freeze({kind:'unavailable',reason:'invalid_candidate'});seen.add(c.id);}
 const candidates=v.candidates.filter(c=>c.eligible),phpMemberTruthy=v.mode==='0190'||v.memberId!==''&&v.memberId!=='0';
 let branch:'member'|'default'='member', matches=phpMemberTruthy?candidates.filter(c=>c.memberMatch):[];
 if(!matches.length){branch='default';if(v.mode==='php-requested'&&!v.defaultTypeFilterVerified)return Object.freeze({kind:'unavailable',reason:'php_default_filter_unverified'});matches=candidates.filter(c=>c.type===0);}
 if(!matches.length)return Object.freeze({kind:'none'});
 matches.sort((a,b)=>b.sort-a.sort||b.createTime-a.createTime||(v.mode==='0190'?b.id-a.id:0));
 const first=matches[0]!,tied=matches.filter(c=>c.sort===first.sort&&c.createTime===first.createTime);
 if(v.mode==='php-requested'&&tied.length>1)return Object.freeze({kind:'ambiguous',branch,ids:Object.freeze(tied.map(c=>c.id).sort((a,b)=>a-b))});
 return Object.freeze({kind:'selected',branch,candidate:first});
}
export type Need=Readonly<{index:number;kind:'image'|'miniprogram'|'video'|'file';sourceRef:string;providerType:'image'|'video'|'file';outputField:'media_id'|'pic_media_id'}>;
/** Describes raw source slots prior to materialization; link and unsupported
 * kinds are dropped by PHP's switch. No media ID is created by this function. */
export function inspectAttachments(input:readonly unknown[]):Readonly<{kind:'described';needs:readonly Need[];dropped:readonly number[]}|{kind:'unavailable';reason:'malformed_attachment'}>{
 let a:readonly unknown[];try{a=clone(input) as readonly unknown[];}catch{return Object.freeze({kind:'unavailable',reason:'malformed_attachment'});}
 if(!Array.isArray(a))return Object.freeze({kind:'unavailable',reason:'malformed_attachment'});
 const needs:Need[]=[],dropped:number[]=[];
 for(let index=0;index<a.length;index++){const x:unknown=a[index];if(!row(x)||typeof x.msgtype!=='string')return Object.freeze({kind:'unavailable',reason:'malformed_attachment'});
  const k:string=x.msgtype;if(k!=='image'&&k!=='miniprogram'&&k!=='video'&&k!=='file'){dropped.push(index);continue;}
  const item=x[k],field=k==='image'||k==='miniprogram'?'pic_url':'url';if(!row(item)||typeof item[field]!=='string'||item[field]==='')return Object.freeze({kind:'unavailable',reason:'malformed_attachment'});
  needs.push(Object.freeze({index,kind:k,sourceRef:item[field] as string,providerType:k==='miniprogram'?'image':k,outputField:k==='miniprogram'?'pic_media_id':'media_id'}));
 }
 return Object.freeze({kind:'described',needs:Object.freeze(needs),dropped:Object.freeze(dropped)});
}
export type ObservedMedia=Readonly<{index:number;status:'observed';mediaId:string|null}|{index:number;status:'unavailable'}>;
/** Given observed material lookup results, mirrors PHP's append/drop and field
 * replacement. Missing observations HOLD; an explicitly observed missing or
 * PHP-empty media ID is dropped. The returned shape is not a send permit. */
export function projectWelcome(input:Readonly<{content:string;customerName:string;attachments:readonly unknown[];media:readonly ObservedMedia[]}>):Readonly<{kind:'ready'|'skipped';text:string;attachments:readonly unknown[]}|{kind:'unavailable';reason:'malformed_attachment'|'material_observation_missing'}>{
 let v:typeof input;try{v=clone(input) as typeof input;}catch{return Object.freeze({kind:'unavailable',reason:'malformed_attachment'});}
 if(!v||typeof v.content!=='string'||typeof v.customerName!=='string'||!Array.isArray(v.media))return Object.freeze({kind:'unavailable',reason:'malformed_attachment'});
 const scan=inspectAttachments(v.attachments);if(scan.kind!=='described')return scan;
 if(v.media.length!==scan.needs.length)return Object.freeze({kind:'unavailable',reason:'material_observation_missing'});
 const map=new Map<number,ObservedMedia>();for(const x of v.media){if(!row(x)||!integer(x.index)||map.has(x.index as number)||!(x.status==='unavailable'||x.status==='observed'&&(x.mediaId===null||typeof x.mediaId==='string')))return Object.freeze({kind:'unavailable',reason:'material_observation_missing'});map.set(x.index as number,x as ObservedMedia);}
 const out:unknown[]=[];for(const need of scan.needs){const m=map.get(need.index);if(!m||m.status==='unavailable')return Object.freeze({kind:'unavailable',reason:'material_observation_missing'});if(m.mediaId===null||m.mediaId===''||m.mediaId==='0')continue;
  const raw=v.attachments[need.index] as Record<string,unknown>,body={...(raw[need.kind] as Record<string,unknown>)};delete body[need.kind==='image'||need.kind==='miniprogram'?'pic_url':'url'];body[need.outputField]=m.mediaId;out.push(Object.freeze({...raw,[need.kind]:Object.freeze(body)}));}
 const text=v.content!==''&&v.content!=='0'?v.content.split('##客户名称##').join(v.customerName):v.content;
 return Object.freeze({kind:(text===''||text==='0')&&out.length===0?'skipped':'ready',text,attachments:Object.freeze(out)});
}
