import type {Hono,MiddlewareHandler} from 'hono';
import type {Env,AppVariables} from '@/env';
import type {Container} from '@/lib/di';
import {ValidateException} from '@/utils/errors';
import {jsonOk} from '@/utils/json';
import type {WelcomeHttpContext} from './WelcomeCrudHttp';
import type {ActionReadScope,ActionListQuery,ActionList,ActionContext} from '@/services/work/ContactActionReadGateway';
import type {ContactActionStatus,ContactActionType} from '@/services/work/ContactActionDecisionContract';
type App={Bindings:Env;Variables:AppVariables};
export interface ContactActionReadPorts{adminAuth:MiddlewareHandler<App>;resolveScope(c:WelcomeHttpContext):Promise<ActionReadScope>;list(c:WelcomeHttpContext,container:Container,scope:ActionReadScope,query:ActionListQuery):Promise<ActionList>;context(c:WelcomeHttpContext,container:Container,scope:ActionReadScope,id:number):Promise<ActionContext>}
const statuses=['PENDING','ENQUEUING','ENQUEUED','PROCESSING','RETRYABLE','SUCCEEDED','SKIPPED','EXPIRED','UNKNOWN','DEAD','CLOSED'];
const types=['WELCOME_SEND','AUTO_TAG','CLIENT_UID_LINK'];
const bad=():never=>{throw new ValidateException('人工处置读取请求无效');};
function identity(c:WelcomeHttpContext):Container{const id=c.get('adminId'),v=c.get('socketAuthVersion'),exp=c.get('socketTokenExp'),db=c.get('container');if(typeof id!=='number'||!Number.isSafeInteger(id)||id<1||typeof v!=='string'||!v||typeof exp!=='number'||!Number.isSafeInteger(exp)||exp<1||!db)return bad();return db;}
function number(s:string|null,fallback:number,max:number):number{if(s===null||s==='')return fallback;if(!/^[0-9]+$/.test(s))return bad();const n=Number(s);if(!Number.isSafeInteger(n))return bad();return Math.max(1,Math.min(n,max));}
function query(url:URL):ActionListQuery{const p=url.searchParams,allowed=['page','limit','status','action_type'];for(const k of p.keys())if(!allowed.includes(k)||p.getAll(k).length!==1)return bad();const status=(p.get('status')??'').trim().toUpperCase(),type=(p.get('action_type')??'').trim().toUpperCase();if((status!==''&&!statuses.includes(status))||(type!==''&&!types.includes(type)))return bad();return Object.freeze({version:1,page:number(p.get('page'),1,100000),limit:number(p.get('limit'),20,100),status:status?status as ContactActionStatus:null,actionType:type?type as ContactActionType:null});}
/** Register scoped candidate routes before legacy dynamic routes; never register as an additional writer. */
export function registerContactActionReadRoutes(router:Hono<App>,ports:ContactActionReadPorts):void{
 router.get('/work/contact_action/scoped-list',ports.adminAuth,async c=>{c.header('Cache-Control','private, no-store');const db=identity(c),q=query(new URL(c.req.url)),scope=await ports.resolveScope(c);return jsonOk(c,await ports.list(c,db,scope,q));});
 router.get('/work/contact_action/:id/decision-context',ports.adminAuth,async c=>{c.header('Cache-Control','private, no-store');const db=identity(c),idText=c.req.param('id');if(!/^[1-9][0-9]*$/.test(idText))return bad();const id=Number(idText);if(!Number.isSafeInteger(id)||id>2147483647||new URL(c.req.url).search!=='')return bad();const scope=await ports.resolveScope(c),header=c.req.header('If-Contact-Action-Context');if(header!==`"${scope.scopeKey}"`)return bad();return jsonOk(c,await ports.context(c,db,scope,id));});
}
