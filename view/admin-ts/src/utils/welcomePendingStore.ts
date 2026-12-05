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
const num = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= 2147483647;
export function readDurablePending(value: unknown): DurableWelcomePending {
 if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw Error('welcome_pending_invalid');
 const d = Object.getOwnPropertyDescriptors(value);
 if (Object.getOwnPropertySymbols(value).length || Object.keys(d).length !== names.length || names.some(k => !d[k] || !d[k]!.enumerable || !('value' in d[k]!))) throw Error('welcome_pending_invalid');
 const v = Object.fromEntries(names.map(k => [k, d[k]!.value]));
 if (v.version !== 1 || typeof v.requestId !== 'string' || !uuid.test(v.requestId) || typeof v.ownerNonce !== 'string' || !uuid.test(v.ownerNonce) || typeof v.fingerprint !== 'string' || !hash.test(v.fingerprint) || !['create','update','delete'].includes(v.operation) || !num(v.actorId,1) || typeof v.corpId !== 'string' || !/^[A-Za-z0-9_-]{1,18}$/.test(v.corpId) || !num(v.welcomeId,0) || !num(v.expectedRevision,0) || (v.operation === 'create' ? v.welcomeId !== 0 || v.expectedRevision !== 0 : v.welcomeId === 0 || v.expectedRevision === 0 || v.expectedRevision === 2147483647)) throw Error('welcome_pending_invalid');
 return Object.freeze(v) as unknown as DurableWelcomePending;
}
function same(a: DurableWelcomePending, b: DurableWelcomePending): boolean { return names.every(k => a[k] === b[k]); }
function readHistory(value:unknown):ConfirmedWelcomeHistory {
 if(!value || typeof value!=='object' || Array.isArray(value) || ![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('welcome_pending_invalid');
 const d=Object.getOwnPropertyDescriptors(value),ks=['version','actorId','corpId','requestId','fingerprint','confirmedAt','receipt'];
 if(Object.getOwnPropertySymbols(value).length || Object.keys(d).length!==ks.length || ks.some(k=>!d[k]||!d[k]!.enumerable||!('value'in d[k]!)))throw Error('welcome_pending_invalid');
 const x=Object.fromEntries(ks.map(k=>[k,d[k]!.value]));
 if(x.version!==1||typeof x.confirmedAt!=='number'||!Number.isSafeInteger(x.confirmedAt)||x.confirmedAt<0||!num(x.actorId,1)||typeof x.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/.test(x.corpId)||typeof x.requestId!=='string'||!uuid.test(x.requestId)||typeof x.fingerprint!=='string'||!hash.test(x.fingerprint))throw Error('welcome_pending_invalid');
 if(!x.receipt||typeof x.receipt!=='object'||Array.isArray(x.receipt)||![Object.prototype,null].includes(Object.getPrototypeOf(x.receipt)))throw Error('welcome_pending_invalid');
 const rd=Object.getOwnPropertyDescriptors(x.receipt),rk=['version','kind','operation','requestId','welcomeId','revision','ownerDigest','authorization'];
 if(Object.getOwnPropertySymbols(x.receipt).length||Object.keys(rd).length!==rk.length||rk.some(k=>!rd[k]||!rd[k]!.enumerable||!('value'in rd[k]!)))throw Error('welcome_pending_invalid');
 const r=Object.fromEntries(rk.map(k=>[k,rd[k]!.value]));
 if(r.version!==1||!['written','replayed'].includes(r.kind)||!['create','update','delete'].includes(r.operation)||r.requestId!==x.requestId||!num(r.welcomeId,1)||!num(r.revision,1)||typeof r.ownerDigest!=='string'||!hash.test(r.ownerDigest)||r.authorization!=='HOLD')throw Error('welcome_pending_invalid');
 return Object.freeze({...x,receipt:Object.freeze(r)}) as unknown as ConfirmedWelcomeHistory;
}
const DB = 'cinashop-welcome-pending-v1', STORE = 'pending', HISTORY = 'history', HISTORY_INDEX = 'actor-corp-time', SLOT = 'active', LOCK = 'cinashop-welcome-pending-v1';
/** IndexedDB readwrite transactions atomically reserve and compare the one slot.
 * A Web Lock serializes slot checks/clear across the intervening HTTP await.
 * Neither browser persistence nor cross-device exclusivity is guaranteed. */
export function createWelcomePendingStore(idb: IDBFactory, locks: LockManager): PendingStore {
 if (!idb || typeof idb.open !== 'function' || !locks || typeof locks.request !== 'function') throw Error('welcome_pending_unavailable');
 function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
   let request: IDBOpenDBRequest, failed = false;
   try { request = idb.open(DB, 2); } catch { reject(Error('welcome_pending_unavailable')); return; }
   request.onupgradeneeded = () => { try {
    const db=request.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE);
    const history=db.objectStoreNames.contains(HISTORY)?request.transaction!.objectStore(HISTORY):db.createObjectStore(HISTORY);
    if(!history.indexNames.contains(HISTORY_INDEX))history.createIndex(HISTORY_INDEX,['actorId','corpId','confirmedAt']);
   } catch { request.transaction?.abort(); } };
   request.onblocked = () => { failed = true; reject(Error('welcome_pending_unavailable')); };
   request.onerror = () => { failed = true; reject(Error('welcome_pending_unavailable')); };
   request.onsuccess = () => { const db = request.result; if (failed) { db.close(); return; } if (!db.objectStoreNames.contains(STORE) || !db.objectStoreNames.contains(HISTORY)) { db.close(); reject(Error('welcome_pending_unavailable')); return; } db.onversionchange = () => db.close(); resolve(db); };
  });
 }
 async function tx<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore, done: (v:T) => void, abort: () => void) => void): Promise<T> {
  const db = await open();
  try { return await new Promise<T>((resolve, reject) => {
   let transaction: IDBTransaction, completed = false; let value!: T;
   try { transaction = db.transaction([STORE, HISTORY], mode, mode === 'readwrite' ? {durability:'strict'} : undefined); } catch { reject(Error('welcome_pending_unavailable')); return; }
   transaction.oncomplete = () => { if (!completed) reject(Error('welcome_pending_unavailable')); else resolve(value); };
   transaction.onabort = transaction.onerror = () => reject(Error('welcome_pending_unavailable'));
   const abort = () => { try { transaction.abort(); } catch { /* already aborted */ } };
   try { action(transaction.objectStore(STORE), v => { value = v; completed = true; }, abort); } catch { abort(); }
  }); } finally { db.close(); }
 }
 function load(): Promise<DurableWelcomePending|null> {
  return tx('readonly', (s, done, abort) => { const r = s.get(SLOT); r.onerror = abort; r.onsuccess = () => { try { done(r.result === undefined ? null : readDurablePending(r.result)); } catch { abort(); } }; });
 }
 function reserve(input: DurableWelcomePending): Promise<void> {
  const value = readDurablePending(input);
  return tx('readwrite', (s, done, abort) => { const r = s.add(value, SLOT); r.onerror = abort; r.onsuccess = () => done(undefined); });
 }
 function assertMatch(input: DurableWelcomePending): Promise<void> {
  const value = readDurablePending(input);
  return tx('readwrite', (s, done, abort) => { const r = s.get(SLOT); r.onerror = abort; r.onsuccess = () => { try {
   if (r.result === undefined || !same(readDurablePending(r.result), value)) { abort(); return; } done(undefined);
  } catch { abort(); } }; });
 }
 function completeMatching(input:DurableWelcomePending, receipt:ConfirmedWelcomeHistory['receipt']):Promise<void> {
  const value=readDurablePending(input), history=readHistory({version:1,actorId:value.actorId,corpId:value.corpId,requestId:value.requestId,fingerprint:value.fingerprint,confirmedAt:Date.now(),receipt});
  if(history.receipt.operation!==value.operation || (value.operation==='create' ? history.receipt.revision!==1 : history.receipt.welcomeId!==value.welcomeId || history.receipt.revision!==value.expectedRevision+1)) throw Error('welcome_pending_invalid');
  return tx('readwrite',(s,done,abort)=>{const r=s.get(SLOT);r.onerror=abort;r.onsuccess=()=>{try {
   if(r.result===undefined || !same(readDurablePending(r.result),value)){abort();return;}
   const put=s.transaction.objectStore(HISTORY).add(history,[value.actorId,value.corpId,value.requestId]);put.onerror=abort;put.onsuccess=()=>{const del=s.delete(SLOT);del.onerror=abort;del.onsuccess=()=>done(undefined);};
  }catch{abort();}};});
 }
 /** Caller has already verified the server outcome and holds the Web Lock.
  * This method atomically archives that confirmed fact and CAS-clears only P.
  * A different valid Q remains untouched; this is not a send/retry permit. */
 function reconcileConfirmed(input:DurableWelcomePending, receipt:ConfirmedWelcomeHistory['receipt']):Promise<Readonly<{remaining:DurableWelcomePending|null}>> {
  const value=readDurablePending(input);
  // Validate/snapshot the received receipt without creating a confirmation time.
  const fact=readHistory({version:1,actorId:value.actorId,corpId:value.corpId,requestId:value.requestId,fingerprint:value.fingerprint,confirmedAt:0,receipt});
  if(fact.receipt.operation!==value.operation || (value.operation==='create' ? fact.receipt.revision!==1 : fact.receipt.welcomeId!==value.welcomeId || fact.receipt.revision!==value.expectedRevision+1)) throw Error('welcome_pending_invalid');
  return tx('readwrite',(s,done,abort)=>{const slot=s.get(SLOT);slot.onerror=abort;slot.onsuccess=()=>{try {
   const active=slot.result===undefined?null:readDurablePending(slot.result);
   if(active && active.requestId===value.requestId && !same(active,value)){abort();return;}
   const historyStore=s.transaction.objectStore(HISTORY), key=[value.actorId,value.corpId,value.requestId];
   const get=historyStore.get(key);get.onerror=abort;get.onsuccess=()=>{try {
    const finish=()=>{
     if(active && same(active,value)){const del=s.delete(SLOT);del.onerror=abort;del.onsuccess=()=>done(Object.freeze({remaining:null}));}
     else done(Object.freeze({remaining:active}));
    };
    if(get.result!==undefined){
     const previous=readHistory(get.result),a=previous.receipt,b=fact.receipt;
     if(previous.actorId!==fact.actorId||previous.corpId!==fact.corpId||previous.requestId!==fact.requestId||previous.fingerprint!==fact.fingerprint||a.version!==b.version||a.operation!==b.operation||a.requestId!==b.requestId||a.welcomeId!==b.welcomeId||a.revision!==b.revision||a.ownerDigest!==b.ownerDigest||a.authorization!==b.authorization){abort();return;}
     finish();return;
    }
    const stored=readHistory({...fact,confirmedAt:Date.now()});const put=historyStore.add(stored,key);
    put.onerror=abort;put.onsuccess=finish;
   }catch{abort();}};
  }catch{abort();}};});
 }
 /** Only call after the server has confirmed this exact reservation permanently void. */
 function clearVoided(input:DurableWelcomePending):Promise<Readonly<{remaining:DurableWelcomePending|null}>> {
  const value=readDurablePending(input);
  return tx('readwrite',(s,done,abort)=>{const get=s.get(SLOT);get.onerror=abort;get.onsuccess=()=>{try {
   const active=get.result===undefined?null:readDurablePending(get.result);
   if(active&&active.requestId===value.requestId&&!same(active,value)){abort();return;}
   // An existing local receipt contradicts a no-effect void; preserve both for review.
   const history=s.transaction.objectStore(HISTORY).get([value.actorId,value.corpId,value.requestId]);history.onerror=abort;history.onsuccess=()=>{try {
    if(history.result!==undefined){abort();return;}
    if(active&&same(active,value)){const del=s.delete(SLOT);del.onerror=abort;del.onsuccess=()=>done(Object.freeze({remaining:null}));}
    else done(Object.freeze({remaining:active}));
   }catch{abort();}};
  }catch{abort();}};});
 }
 function listHistory(actorId:number,corpId:string):Promise<readonly ConfirmedWelcomeHistory[]> {
  if(!num(actorId,1)||typeof corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/.test(corpId))return Promise.reject(Error('welcome_pending_invalid'));
  return tx('readonly',(s,done,abort)=>{try {
   const range=IDBKeyRange.bound([actorId,corpId,0],[actorId,corpId,Number.MAX_SAFE_INTEGER]);
   const out:ConfirmedWelcomeHistory[]=[];
   const req=s.transaction.objectStore(HISTORY).index(HISTORY_INDEX).openCursor(range,'prev');
   req.onerror=abort;req.onsuccess=()=>{try {
    const cursor=req.result;if(!cursor){done(Object.freeze(out));return;}
    const value=readHistory(cursor.value);if(value.actorId!==actorId||value.corpId!==corpId){abort();return;}
    out.push(value);if(out.length===20){done(Object.freeze(out));return;}cursor.continue();
   }catch{abort();}};
  }catch{abort();}});
 }
 return Object.freeze({ exclusive: async <T>(work: () => Promise<T>): Promise<T> => await locks.request(LOCK, {mode:'exclusive'}, () => work()), load, reserve, assertMatch, completeMatching, reconcileConfirmed, clearVoided, listHistory });
}
export async function welcomeWireFingerprint(wire: Readonly<{method:string;path:string;headers:Readonly<Record<string,string>>;body?:string}>, subtle: SubtleCrypto): Promise<string> {
 const text = JSON.stringify({version:1,method:wire.method,path:wire.path,context:wire.headers['If-Welcome-Context'],ifMatch:wire.headers['If-Match'] ?? null,body:wire.body ?? null});
 const digest = await subtle.digest('SHA-256', new TextEncoder().encode('cinashop.welcome.wire.v225\n' + text));
 return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
}
