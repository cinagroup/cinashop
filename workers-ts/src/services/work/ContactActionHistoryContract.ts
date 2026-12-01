/** Strict presentation contract for rows returned by a server-bound combined
 * query. Decoding is not authorization and does not prove tenant provenance.
 * Legacy audit rows carry no corp, action key, action type, or revision in the
 * source table: a trusted query must independently prove their attribution or
 * report legacy unavailable. Never derive that proof from current outbox alone.
 * Reason and provider hash are sensitive and require live manage permission.
 * requestHash is the normalized-decision hash, not the wire fingerprint. */
export type HistorySource='legacy_audit'|'decision_receipt';
export type ContactActionHistoryRow=Readonly<{
 sourceKind:HistorySource;sourceId:string;tieKey:string;corpId:string;actorId:number;actionId:number;
 actionKey:string|null;actionType:'WELCOME_SEND'|'AUTO_TAG'|'CLIENT_UID_LINK'|null;
 versionBefore:number|null;versionAfter:number|null;requestKey:string;requestHash:string;wireFingerprint:string|null;
 operation:'CONFIRM_SUCCEEDED'|'RETRY_WITH_RISK'|'CLOSE';fromStatus:'UNKNOWN'|'DEAD';toStatus:'SUCCEEDED'|'RETRYABLE'|'CLOSED';
 reason:string;riskAccepted:boolean;providerReferenceHash:string|null;occurredAt:number;
}>;
/** count covers only the explicitly declared source availability. An unavailable
 * legacy source means the page is partial, not a complete historical count. */
export type ContactActionHistoryPage=Readonly<{version:1;kind:'action-history';coverage:'decision-receipts-only'|'verified-combined';corpId:string;actionId:number;actionKey:string;page:number;limit:number;count:number;rows:readonly ContactActionHistoryRow[];legacyAvailability:'unavailable'|'verified';authorization:'HOLD'}>;
const bad=():never=>{throw Error('contact_action_history_invalid');};
const int=(x:unknown,min=0,max=2147483647):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
function object(value:unknown,keys:readonly string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))return bad();const ds=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(value).length!==keys.length||keys.some(k=>!ds[k]||!ds[k]!.enumerable||!('value'in ds[k]!)))return bad();return Object.fromEntries(keys.map(k=>[k,ds[k]!.value]));}
const rowKeys=['sourceKind','sourceId','tieKey','corpId','actorId','actionId','actionKey','actionType','versionBefore','versionAfter','requestKey','requestHash','wireFingerprint','operation','fromStatus','toStatus','reason','riskAccepted','providerReferenceHash','occurredAt'] as const;
function row(input:unknown,corpId:string,actionId:number,legacyAvailability:'unavailable'|'verified'):ContactActionHistoryRow {
 const x=object(input,rowKeys);
 if(x.corpId!==corpId||x.actionId!==actionId||!int(x.actorId,1)||!uuid(x.requestKey)||!hash(x.requestHash)||!['CONFIRM_SUCCEEDED','RETRY_WITH_RISK','CLOSE'].includes(x.operation as string)||!['UNKNOWN','DEAD'].includes(x.fromStatus as string)||!['SUCCEEDED','RETRYABLE','CLOSED'].includes(x.toStatus as string)||typeof x.reason!=='string'||x.reason.length===0||Array.from(x.reason).length>500||typeof x.riskAccepted!=='boolean'||(x.operation==='RETRY_WITH_RISK'&&!x.riskAccepted)||(x.providerReferenceHash!==null&&!hash(x.providerReferenceHash))||!int(x.occurredAt))return bad();
 if(x.sourceKind==='legacy_audit'){
  if(legacyAvailability!=='verified'||typeof x.sourceId!=='string'||!/^[1-9][0-9]{0,9}$/.test(x.sourceId)||Number(x.sourceId)>2147483647||x.tieKey!==`legacy_audit:${x.sourceId.padStart(10,'0')}`||x.actionKey!==null||x.actionType!==null||x.versionBefore!==null||x.versionAfter!==null||x.wireFingerprint!==null)return bad();
 }else if(x.sourceKind==='decision_receipt'){
  if(typeof x.reason!=='string'||x.reason.length<8||x.reason.length>500||/[\u0000-\u001f\u007f]/.test(x.reason)||!uuid(x.sourceId)||x.tieKey!==`decision_receipt:${x.sourceId}`||!hash(x.actionKey)||!['WELCOME_SEND','AUTO_TAG','CLIENT_UID_LINK'].includes(x.actionType as string)||!int(x.versionBefore,1,2147483646)||x.versionAfter!==x.versionBefore+1||!hash(x.wireFingerprint)||(x.operation==='CONFIRM_SUCCEEDED'&&(x.fromStatus!=='UNKNOWN'||x.toStatus!=='SUCCEEDED'))||(x.operation==='RETRY_WITH_RISK'&&(x.actionType==='WELCOME_SEND'||x.toStatus!=='RETRYABLE'))||(x.operation==='CLOSE'&&x.toStatus!=='CLOSED')||!int(x.occurredAt,1))return bad();
 }else return bad();
 return Object.freeze(x) as unknown as ContactActionHistoryRow;
}
/** Enforce one joint ordered page; callers must obtain count and rows in one
 * server snapshot, not merge independent per-source pages. This function can
 * verify ordering and page shape but cannot independently prove DB completeness. */
export function readContactActionHistoryPage(input:unknown,expected:Readonly<{corpId:string;actionId:number;actionKey:string;page:number;limit:number}>):ContactActionHistoryPage {
 const e=object(expected,['corpId','actionId','actionKey','page','limit']);if(typeof e.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/.test(e.corpId)||!int(e.actionId,1)||!hash(e.actionKey)||!int(e.page,1,100000)||!int(e.limit,1,100))return bad();
 const x=object(input,['version','kind','coverage','legacyAvailability','corpId','actionId','actionKey','page','limit','count','rows','authorization']);
 if(x.version!==1||x.kind!=='action-history'||x.corpId!==e.corpId||x.actionId!==e.actionId||x.actionKey!==e.actionKey||x.page!==e.page||x.limit!==e.limit||!int(x.count,0,Number.MAX_SAFE_INTEGER)||!((x.coverage==='decision-receipts-only'&&x.legacyAvailability==='unavailable')||(x.coverage==='verified-combined'&&x.legacyAvailability==='verified'))||x.authorization!=='HOLD'||!Array.isArray(x.rows)||Object.getPrototypeOf(x.rows)!==Array.prototype||Reflect.ownKeys(x.rows).length!==x.rows.length+1)return bad();
 const available=x.legacyAvailability as 'unavailable'|'verified',remaining=BigInt(x.count)-(BigInt(e.page)-1n)*BigInt(e.limit),expectedLength=remaining<=0n?0:remaining<BigInt(e.limit)?Number(remaining):e.limit;
 if(x.rows.length!==expectedLength)return bad();const rows:ContactActionHistoryRow[]=[];const seen=new Set<string>();
 for(let i=0;i<x.rows.length;i++){const d=Object.getOwnPropertyDescriptor(x.rows,String(i));if(!d||!d.enumerable||!('value'in d))return bad();const value=row(d.value,e.corpId,e.actionId,available);if(value.sourceKind==='decision_receipt'&&value.actionKey!==e.actionKey)return bad();if(seen.has(value.tieKey))return bad();const previous=rows[i-1];if(previous&&(previous.occurredAt<value.occurredAt||(previous.occurredAt===value.occurredAt&&previous.tieKey>=value.tieKey)))return bad();seen.add(value.tieKey);rows.push(value);}
 return Object.freeze({version:1,kind:'action-history',coverage:x.coverage as 'decision-receipts-only'|'verified-combined',corpId:e.corpId,actionId:e.actionId,actionKey:e.actionKey,page:e.page,limit:e.limit,count:x.count,rows:Object.freeze(rows),legacyAvailability:available,authorization:'HOLD'});
}
