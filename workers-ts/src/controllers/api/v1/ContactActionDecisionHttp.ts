import type {Hono,MiddlewareHandler} from 'hono';
import type {Env,AppVariables} from '@/env';
import type {Container} from '@/lib/di';
import {ValidateException} from '@/utils/errors';
import {jsonOk} from '@/utils/json';
import {readActionPending} from '@/services/work/ContactActionIntentProtocol';
import type {discoverActionReservation,reserveActionDecision,settleActionReservation,readActionOutcome,writeActionDecision,ActionReference} from '@/services/work/ContactActionDecisionGateway';
import type {WelcomeHttpContext} from './WelcomeCrudHttp';

type App={Bindings:Env;Variables:AppVariables};
export interface ContactActionDecisionHttpPorts {
 adminAuth:MiddlewareHandler<App>;
 discover:typeof discoverActionReservation;
 reserve:typeof reserveActionDecision;
 settle:typeof settleActionReservation;
 outcome:typeof readActionOutcome;
 write:typeof writeActionDecision;
}
const invalid=():never=>{throw new ValidateException('人工处置请求无效');};
const keys=['version','requestId','fingerprint','actionId','actionKey','actionType','actionVersion','observedStateHash','operation','fromStatus','actorId','corpId','scopeKey'] as const;
function identity(c:WelcomeHttpContext):Container {
 const id=c.get('adminId'),v=c.get('socketAuthVersion'),exp=c.get('socketTokenExp'),db=c.get('container');
 if(typeof id!=='number'||!Number.isSafeInteger(id)||id<1||typeof v!=='string'||!v||typeof exp!=='number'||!Number.isSafeInteger(exp)||exp<1||!db)return invalid();
 return db;
}
function requestPath(c:WelcomeHttpContext,path:string):void {
 const u=new URL(c.req.raw.url);
 if(u.pathname!==`/adminapi${path}`||c.req.raw.url.includes('?')||u.search!==''||u.hash!=='')invalid();
}
function contentType(c:WelcomeHttpContext):void {
 const type=c.req.header('content-type');
 if(!type||!/^application\/json(?:\s*;\s*charset\s*=\s*utf-8)?\s*$/i.test(type))invalid();
}
/** Bound the stream before allocation, reject invalid UTF-8/BOM and retain the
 * exact decoded text. No request body is logged or written to durable storage. */
async function readText(c:WelcomeHttpContext,max:number):Promise<string> {
 contentType(c);const req=c.req.raw;const length=req.headers.get('content-length');
 if(length!==null&&(!/^(0|[1-9][0-9]*)$/.test(length)||Number(length)>max))return invalid();
 if(!req.body)return invalid();const reader=req.body.getReader();const chunks:Uint8Array[]=[];let size=0,count=0;
 try {for(;;){const part=await reader.read();if(part.done)break;if(!(part.value instanceof Uint8Array)||++count>4096)return invalid();size+=part.value.byteLength;if(size>max)return invalid();chunks.push(part.value.slice());}}
 catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let off=0;for(const chunk of chunks){bytes.set(chunk,off);off+=chunk.byteLength;}
 if(bytes.length>=3&&bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf)return invalid();
 try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{return invalid();}
}
function parsed(text:string):unknown {try{return JSON.parse(text) as unknown;}catch{return invalid();}}
function exact(value:unknown,names:readonly string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||(Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null))return invalid();
 const all=Reflect.ownKeys(value);if(all.length!==names.length||all.some(k=>typeof k!=='string'||!names.includes(k)))return invalid();
 const out:Record<string,unknown>=Object.create(null);for(const key of names){const d=Object.getOwnPropertyDescriptor(value,key);if(!d||!d.enumerable||!('value'in d))return invalid();out[key]=d.value;}return out;
}
function reference(value:unknown):ActionReference {
 const x=exact(value,keys);const ownerNonce=x.requestId==='ffffffff-ffff-4fff-8fff-ffffffffffff'?'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee':'ffffffff-ffff-4fff-8fff-ffffffffffff';
 let p:ReturnType<typeof readActionPending>;try{p=readActionPending({...x,ownerNonce});}catch{return invalid();}
 const out:Record<string,unknown>={};for(const k of keys)out[k]=p[k];return Object.freeze(out) as unknown as ActionReference;
}
function headerReference(c:WelcomeHttpContext):ActionReference {
 const raw=c.req.header('If-Contact-Action-Reference');if(!raw||new TextEncoder().encode(raw).length>8192)return invalid();
 const r=reference(parsed(raw));if(raw!==JSON.stringify(r))return invalid();return r;
}
function sameActor(c:WelcomeHttpContext,r:ActionReference):void{if(r.actorId!==c.get('adminId'))invalid();}

/** Isolated candidate. It must replace old registration at commissioning;
 * headers are equality preconditions, never tenant or actor authorization. */
export function registerContactActionDecisionRoutes(router:Hono<App>,ports:ContactActionDecisionHttpPorts):void {
 router.get('/work/contact_action/reservation',ports.adminAuth,async c=>{
  c.header('Cache-Control','private, no-store');const db=identity(c);requestPath(c,'/work/contact_action/reservation');return jsonOk(c,await ports.discover(c,db));
 });
 router.post('/work/contact_action/reservation',ports.adminAuth,async c=>{
  c.header('Cache-Control','private, no-store');const db=identity(c);requestPath(c,'/work/contact_action/reservation');const r=reference(parsed(await readText(c,8192)));sameActor(c,r);return jsonOk(c,await ports.reserve(c,db,r));
 });
 router.post('/work/contact_action/reservation/settle',ports.adminAuth,async c=>{
  c.header('Cache-Control','private, no-store');const db=identity(c);requestPath(c,'/work/contact_action/reservation/settle');const x=exact(parsed(await readText(c,8192)),['reference','action']);const r=reference(x.reference);sameActor(c,r);if(x.action!=='ack'&&x.action!=='void')return invalid();return jsonOk(c,await ports.settle(c,db,r,x.action));
 });
 router.post('/work/contact_action/outcome',ports.adminAuth,async c=>{
  c.header('Cache-Control','private, no-store');const db=identity(c);requestPath(c,'/work/contact_action/outcome');const r=reference(parsed(await readText(c,8192)));sameActor(c,r);return jsonOk(c,await ports.outcome(c,db,r));
 });
 router.post('/work/contact_action/:id/decision-v230',ports.adminAuth,async c=>{
  c.header('Cache-Control','private, no-store');const db=identity(c),idText=c.req.param('id');
  if(!/^[1-9][0-9]{0,9}$/.test(idText))return invalid();const id=Number(idText);if(!Number.isSafeInteger(id)||id>2147483647)return invalid();
  const path=`/work/contact_action/${idText}/decision-v230`;requestPath(c,path);
  const r=headerReference(c);sameActor(c,r);
  const context=c.req.header('If-Contact-Action-Context'),key=c.req.header('If-Contact-Action-Key'),version=c.req.header('If-Contact-Action-Version'),observation=c.req.header('If-Contact-Action-Observation'),requestId=c.req.header('Idempotency-Key');
  if(r.actionId!==id||context!==`"${r.scopeKey}"`||key!==r.actionKey||version!==String(r.actionVersion)||observation!==r.observedStateHash||requestId!==r.requestId)return invalid();
  const body=await readText(c,32768);const wire=Object.freeze({method:'POST' as const,path,context,actionKey:key,actionVersion:r.actionVersion,observedStateHash:observation,body});
  return jsonOk(c,await ports.write(c,db,r,wire));
 });
}
