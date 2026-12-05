import type {Hono,MiddlewareHandler} from 'hono';
import type {Env,AppVariables} from '@/env';
import type {Container} from '@/lib/di';
import {ValidateException} from '@/utils/errors';
import {jsonOk} from '@/utils/json';
import type {WelcomeHttpContext} from './WelcomeCrudHttp';
import type {WelcomeReservationEnvelope,WelcomeReservationReference} from '@/services/work/WelcomeReservationGateway';
type App={Bindings:Env;Variables:AppVariables};
export interface WelcomeReservationHttpPorts {
 adminAuth:MiddlewareHandler<App>;
 resolveRecoveryCorp(c:WelcomeHttpContext):Promise<string>;
 discoverReservation(c:WelcomeHttpContext,container:Container,corpId:string):Promise<WelcomeReservationEnvelope>;
 reserveRequest(c:WelcomeHttpContext,container:Container,corpId:string,reference:WelcomeReservationReference):Promise<WelcomeReservationEnvelope>;
 settleReservation(c:WelcomeHttpContext,container:Container,corpId:string,reference:WelcomeReservationReference,action:'ack'|'void'):Promise<WelcomeReservationEnvelope>;
}
function identity(c:WelcomeHttpContext):Container{const id=c.get('adminId'),v=c.get('socketAuthVersion'),exp=c.get('socketTokenExp'),container=c.get('container');if(typeof id!=='number'||!Number.isSafeInteger(id)||id<1||typeof v!=='string'||!v||typeof exp!=='number'||!Number.isSafeInteger(exp)||exp<1||!container)throw new ValidateException('管理员身份无效');return container;}
function canonical(c:WelcomeHttpContext,suffix:string):void{const template=c.req.routePath;if(typeof template!=='string'||!template.endsWith(suffix))throw new ValidateException('预留路径无效');const prefix=template.slice(0,-suffix.length);if(prefix!==''&&!/^(?:\/[A-Za-z0-9_-]+)+$/.test(prefix))throw new ValidateException('预留路径无效');let url:URL;try{url=new URL(c.req.url);}catch{throw new ValidateException('预留路径无效');}if(url.pathname!==prefix+suffix||url.search!==''||url.href.includes('?')||url.hash!=='')throw new ValidateException('预留路径无效');}
async function body(c:WelcomeHttpContext,keys:readonly string[]):Promise<Record<string,unknown>>{let value:unknown;try{value=await c.req.json();}catch{throw new ValidateException('预留请求无效');}if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!==[...keys].sort().join(','))throw new ValidateException('预留请求无效');return value as Record<string,unknown>;}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash=/^[0-9a-f]{64}$/;
const num=(v:unknown,min:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=2147483647;
function reference(x:Record<string,unknown>):WelcomeReservationReference{if(x.version!==1||typeof x.requestId!=='string'||!uuid.test(x.requestId)||typeof x.fingerprint!=='string'||!hash.test(x.fingerprint)||!['create','update','delete'].includes(x.operation as string)||(x.operation==='create'?(x.welcomeId!==0||x.expectedRevision!==0):(!num(x.welcomeId,1)||!num(x.expectedRevision,1)||x.expectedRevision===2147483647)))throw new ValidateException('预留请求无效');return Object.freeze({version:1,requestId:x.requestId,fingerprint:x.fingerprint,operation:x.operation,welcomeId:x.welcomeId,expectedRevision:x.expectedRevision}) as unknown as WelcomeReservationReference;}
/** Literal routes must precede /:id. Recovery depends on current identity/corp, not the old filter context. */
export function registerWelcomeReservationRoutes(router:Hono<App>,ports:WelcomeReservationHttpPorts):void{
 router.get('/work/welcome/reservation',ports.adminAuth,async c=>{c.header('Cache-Control','private, no-store');canonical(c,'/work/welcome/reservation');const db=identity(c),corp=await ports.resolveRecoveryCorp(c);return jsonOk(c,await ports.discoverReservation(c,db,corp));});
 router.post('/work/welcome/reservation',ports.adminAuth,async c=>{c.header('Cache-Control','private, no-store');canonical(c,'/work/welcome/reservation');const db=identity(c),x=await body(c,['version','requestId','fingerprint','operation','welcomeId','expectedRevision']),ref=reference(x),corp=await ports.resolveRecoveryCorp(c);return jsonOk(c,await ports.reserveRequest(c,db,corp,ref));});
 router.post('/work/welcome/reservation/settle',ports.adminAuth,async c=>{c.header('Cache-Control','private, no-store');canonical(c,'/work/welcome/reservation/settle');const db=identity(c),x=await body(c,['version','requestId','fingerprint','operation','welcomeId','expectedRevision','action']);if(x.action!=='ack'&&x.action!=='void')throw new ValidateException('结算请求无效');const ref=reference(x),action=x.action,corp=await ports.resolveRecoveryCorp(c);return jsonOk(c,await ports.settleReservation(c,db,corp,ref,action));});
}
