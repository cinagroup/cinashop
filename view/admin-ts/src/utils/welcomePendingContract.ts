/** The only durable data are a write fingerprint and non-secret recovery
 * identity/operation metadata. Neither the body nor bearer is stored. */
export type PendingOperation = 'create' | 'update' | 'delete';
export interface DurableWelcomePending {
 readonly version: 1; readonly requestId: string; readonly fingerprint: string;
 readonly operation: PendingOperation; readonly welcomeId: number; readonly expectedRevision: number;
 readonly actorId: number; readonly corpId: string; readonly ownerNonce: string;
}
export interface ConfirmedWelcomeHistory {
 readonly version:1; readonly actorId:number; readonly corpId:string; readonly requestId:string; readonly fingerprint:string; readonly confirmedAt:number;
 readonly receipt:Readonly<{version:1;kind:'written'|'replayed';operation:PendingOperation;requestId:string;welcomeId:number;revision:number;ownerDigest:string;authorization:'HOLD'}>;
}
export interface PendingStore {
 exclusive<T>(work: () => Promise<T>): Promise<T>;
 load(): Promise<DurableWelcomePending | null>;
 reserve(value: DurableWelcomePending): Promise<void>;
 assertMatch(value: DurableWelcomePending): Promise<void>;
 completeMatching(value: DurableWelcomePending, receipt: ConfirmedWelcomeHistory['receipt']): Promise<void>;
 reconcileConfirmed(value:DurableWelcomePending,receipt:ConfirmedWelcomeHistory['receipt']):Promise<Readonly<{remaining:DurableWelcomePending|null}>>;
 clearVoided(value:DurableWelcomePending):Promise<Readonly<{remaining:DurableWelcomePending|null}>>;
 listHistory(actorId:number,corpId:string): Promise<readonly ConfirmedWelcomeHistory[]>;
}
const names = ['version','requestId','fingerprint','operation','welcomeId','expectedRevision','actorId','corpId','ownerNonce'] as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash = /^[0-9a-f]{64}$/;
export const isWelcomeInteger = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= 2147483647;
export function readDurablePending(value: unknown): DurableWelcomePending {
 if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw Error('welcome_pending_invalid');
 const d = Object.getOwnPropertyDescriptors(value);
 if (Object.getOwnPropertySymbols(value).length || Object.keys(d).length !== names.length || names.some(k => !d[k] || !d[k]!.enumerable || !('value' in d[k]!))) throw Error('welcome_pending_invalid');
 const v = Object.fromEntries(names.map(k => [k, d[k]!.value]));
 if (v.version !== 1 || typeof v.requestId !== 'string' || !uuid.test(v.requestId) || typeof v.ownerNonce !== 'string' || !uuid.test(v.ownerNonce) || typeof v.fingerprint !== 'string' || !hash.test(v.fingerprint) || !['create','update','delete'].includes(v.operation) || !isWelcomeInteger(v.actorId,1) || typeof v.corpId !== 'string' || !/^[A-Za-z0-9_-]{1,18}$/.test(v.corpId) || !isWelcomeInteger(v.welcomeId,0) || !isWelcomeInteger(v.expectedRevision,0) || (v.operation === 'create' ? v.welcomeId !== 0 || v.expectedRevision !== 0 : v.welcomeId === 0 || v.expectedRevision === 0 || v.expectedRevision === 2147483647)) throw Error('welcome_pending_invalid');
 return Object.freeze(v) as unknown as DurableWelcomePending;
}
export function samePending(a: DurableWelcomePending, b: DurableWelcomePending): boolean { return names.every(k => a[k] === b[k]); }
export function readHistory(value:unknown):ConfirmedWelcomeHistory {
 if(!value || typeof value!=='object' || Array.isArray(value) || ![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('welcome_pending_invalid');
 const d=Object.getOwnPropertyDescriptors(value),ks=['version','actorId','corpId','requestId','fingerprint','confirmedAt','receipt'];
 if(Object.getOwnPropertySymbols(value).length || Object.keys(d).length!==ks.length || ks.some(k=>!d[k]||!d[k]!.enumerable||!('value'in d[k]!)))throw Error('welcome_pending_invalid');
 const x=Object.fromEntries(ks.map(k=>[k,d[k]!.value]));
 if(x.version!==1||typeof x.confirmedAt!=='number'||!Number.isSafeInteger(x.confirmedAt)||x.confirmedAt<0||!isWelcomeInteger(x.actorId,1)||typeof x.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/.test(x.corpId)||typeof x.requestId!=='string'||!uuid.test(x.requestId)||typeof x.fingerprint!=='string'||!hash.test(x.fingerprint))throw Error('welcome_pending_invalid');
 if(!x.receipt||typeof x.receipt!=='object'||Array.isArray(x.receipt)||![Object.prototype,null].includes(Object.getPrototypeOf(x.receipt)))throw Error('welcome_pending_invalid');
 const rd=Object.getOwnPropertyDescriptors(x.receipt),rk=['version','kind','operation','requestId','welcomeId','revision','ownerDigest','authorization'];
 if(Object.getOwnPropertySymbols(x.receipt).length||Object.keys(rd).length!==rk.length||rk.some(k=>!rd[k]||!rd[k]!.enumerable||!('value'in rd[k]!)))throw Error('welcome_pending_invalid');
 const r=Object.fromEntries(rk.map(k=>[k,rd[k]!.value]));
 if(r.version!==1||!['written','replayed'].includes(r.kind)||!['create','update','delete'].includes(r.operation)||r.requestId!==x.requestId||!isWelcomeInteger(r.welcomeId,1)||!isWelcomeInteger(r.revision,1)||typeof r.ownerDigest!=='string'||!hash.test(r.ownerDigest)||r.authorization!=='HOLD')throw Error('welcome_pending_invalid');
 return Object.freeze({...x,receipt:Object.freeze(r)}) as unknown as ConfirmedWelcomeHistory;
}
