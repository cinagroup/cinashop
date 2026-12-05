import {readActionPending,sameActionPending,type ActionPending} from './contactActionIntent';
export interface ContactActionPendingStore {
 exclusive<T>(work:()=>Promise<T>):Promise<T>;
 load():Promise<ActionPending|null>;
 reserve(value:ActionPending):Promise<void>;
 assertMatch(value:ActionPending):Promise<void>;
 clearTerminal(value:ActionPending):Promise<Readonly<{remaining:ActionPending|null}>>;
}
const DB='cinashop-contact-action-pending-v1', SLOT='active', STORE='pending', LOCK='cinashop-contact-action-pending-v1';
/** Separate from welcome. Stores only the validated reference and owner nonce.
 * Caller must hold the Web Lock during HTTP and may clear only after a verified
 * explicit server terminal state. The IndexedDB transaction performs the CAS. */
export function createContactActionPendingStore(idb:IDBFactory,locks:LockManager):ContactActionPendingStore {
 if(!idb||!locks||typeof idb.open!=='function'||typeof locks.request!=='function')throw Error('contact_action_store_unavailable');
 function open():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{let req:IDBOpenDBRequest;let failed=false;try{req=idb.open(DB,1);}catch{reject(Error('contact_action_store_unavailable'));return;}
  req.onupgradeneeded=()=>{try{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE);}catch{req.transaction?.abort();}};
  req.onblocked=req.onerror=()=>{failed=true;reject(Error('contact_action_store_unavailable'));};
  req.onsuccess=()=>{const db=req.result;if(failed||!db.objectStoreNames.contains(STORE)){db.close();if(!failed)reject(Error('contact_action_store_unavailable'));return;}db.onversionchange=()=>db.close();resolve(db);};});}
 async function tx<T>(mode:IDBTransactionMode,run:(s:IDBObjectStore,done:(v:T)=>void,abort:()=>void)=>void):Promise<T>{const db=await open();try{return await new Promise<T>((resolve,reject)=>{let t:IDBTransaction;let ready=false;let result:T;try{t=db.transaction(STORE,mode,mode==='readwrite'?{durability:'strict'}:undefined);}catch{reject(Error('contact_action_store_unavailable'));return;}t.oncomplete=()=>ready?resolve(result):reject(Error('contact_action_store_unavailable'));t.onerror=t.onabort=()=>reject(Error('contact_action_store_unavailable'));const abort=()=>{try{t.abort();}catch{/* already closed */}};try{run(t.objectStore(STORE),v=>{result=v;ready=true;},abort);}catch{abort();}});}finally{db.close();}}
 function load():Promise<ActionPending|null>{return tx('readonly',(s,done,abort)=>{const r=s.get(SLOT);r.onerror=abort;r.onsuccess=()=>{try{done(r.result===undefined?null:readActionPending(r.result));}catch{abort();}};});}
 function reserve(input:ActionPending):Promise<void>{const p=readActionPending(input);return tx('readwrite',(s,done,abort)=>{const r=s.add(p,SLOT);r.onerror=abort;r.onsuccess=()=>done(undefined);});}
 function assertMatch(input:ActionPending):Promise<void>{const p=readActionPending(input);return tx('readwrite',(s,done,abort)=>{const r=s.get(SLOT);r.onerror=abort;r.onsuccess=()=>{try{if(r.result===undefined||!sameActionPending(p,readActionPending(r.result)))return abort();done(undefined);}catch{abort();}};});}
 function clearTerminal(input:ActionPending):Promise<Readonly<{remaining:ActionPending|null}>>{const p=readActionPending(input);return tx('readwrite',(s,done,abort)=>{const r=s.get(SLOT);r.onerror=abort;r.onsuccess=()=>{try{const active=r.result===undefined?null:readActionPending(r.result);if(active&&active.requestId===p.requestId&&!sameActionPending(active,p))return abort();if(!active||!sameActionPending(active,p)){done(Object.freeze({remaining:active}));return;}const d=s.delete(SLOT);d.onerror=abort;d.onsuccess=()=>done(Object.freeze({remaining:null}));}catch{abort();}};});}
 return Object.freeze({exclusive:async<T>(work:()=>Promise<T>)=>await locks.request(LOCK,{mode:'exclusive'},work),load,reserve,assertMatch,clearTerminal});
}
