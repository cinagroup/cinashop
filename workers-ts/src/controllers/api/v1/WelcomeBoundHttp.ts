import type {Hono} from 'hono';
import type {Env,AppVariables} from '@/env';
import type {Container} from '@/lib/di';
import {ValidateException} from '@/utils/errors';
import {jsonOk} from '@/utils/json';
import {registerWelcomeCrudRoutes,type WelcomeCrudHttpPorts,type WelcomeHttpContext} from './WelcomeCrudHttp';
import type {WelcomeListQuery,WelcomeListReceipt} from '@/services/work/WelcomeListGateway';
import {registerWelcomeReservationRoutes,type WelcomeReservationHttpPorts} from './WelcomeReservationHttp';

export interface WelcomeContextReceipt {readonly version:2;readonly kind:'welcome-context';readonly scopeKey:string;readonly actorId:number;readonly corpId:string;readonly authorization:'HOLD'}
export interface BoundWelcomeHttpPorts<Scope> extends WelcomeCrudHttpPorts<Scope>, WelcomeReservationHttpPorts {
 listWelcome(c:WelcomeHttpContext,container:Container,scope:Scope,query:WelcomeListQuery):Promise<WelcomeListReceipt>;
 /** Derive only from a trusted server observation. Never read authority from a header. */
 contextKey(scope:Scope):string;
 contextCorp(scope:Scope):string;
 /** Actual session/barrier/live view authorization, not a static client claim. */
 authorizeContext(c:WelcomeHttpContext,container:Container,scope:Scope):Promise<WelcomeContextReceipt>;
}
function key<Scope>(ports:BoundWelcomeHttpPorts<Scope>,scope:Scope):string {
 const value=ports.contextKey(scope);if(typeof value!=='string'||!/^[0-9a-f]{64}$/.test(value))throw new ValidateException('欢迎语配置上下文不可用');return value;
}
function container(c:WelcomeHttpContext):Container {
 const id=c.get('adminId'),version=c.get('socketAuthVersion'),exp=c.get('socketTokenExp'),value=c.get('container');
 if(typeof id!=='number'||!Number.isSafeInteger(id)||id<1||typeof version!=='string'||!version||typeof exp!=='number'||!Number.isSafeInteger(exp)||exp<1||!value)throw new ValidateException('管理员身份无效');return value;
}
/** Source candidate only. It must replace the unbound v220 registration at
 * commissioning, not be registered alongside it. A context tag is an equality
 * precondition; it grants no actor/corp/filter authority or retry permission.
 * Real config writers and the physical transaction need the original gates. */
export function registerBoundWelcomeCrudRoutes<Scope>(router:Hono<{Bindings:Env;Variables:AppVariables}>,ports:BoundWelcomeHttpPorts<Scope>):void {
 registerWelcomeReservationRoutes(router,ports);
 // Register the literal before /:id; a preview/list row is never a revision.
 router.get('/work/welcome/context',ports.adminAuth,async c=>{
  c.header('Cache-Control','private, no-store');
  const runtime=container(c),scope=await ports.resolveScope(c),expected=key(ports,scope);
  const result=await ports.authorizeContext(c,runtime,scope);
  if(result.version!==2||result.kind!=='welcome-context'||result.scopeKey!==expected||result.actorId!==c.get('adminId')||result.corpId!==ports.contextCorp(scope)||typeof result.corpId!=='string'||!/^[A-Za-z0-9_-]{1,18}$/.test(result.corpId)||result.authorization!=='HOLD'||Object.keys(result).sort().join(',')!=='actorId,authorization,corpId,kind,scopeKey,version')throw new ValidateException('欢迎语配置上下文回执无效');
  return jsonOk(c,result);
 });
 // Literal list precedes /:id. A context header compares observations only;
 // authorization remains in the same-transaction live-checked list gateway.
 router.get('/work/welcome/list',ports.adminAuth,async c=>{
  c.header('Cache-Control','private, no-store');
  const header=c.req.header('If-Welcome-Context'),match=header?.match(/^"([0-9a-f]{64})"$/);
  if(!match)throw new ValidateException('缺少欢迎语配置上下文');
  const runtime=container(c),scope=await ports.resolveScope(c);
  if(match[1]!==key(ports,scope))throw new ValidateException('欢迎语配置已变化，请重新核实');
  const number=(name:'page'|'limit')=>{const raw=c.req.queries(name);if(!raw)return 0;if(raw.length!==1||!/^(0|[1-9][0-9]*)$/.test(raw[0]))throw new ValidateException('分页参数无效');const n=Number(raw[0]);if(!Number.isSafeInteger(n)||n>2147483647)throw new ValidateException('分页参数无效');return n;};
  const times=c.req.queries('add_time');if(times&&times.length!==1)throw new ValidateException('时间参数无效');
  const result=await ports.listWelcome(c,runtime,scope,{page:number('page'),limit:number('limit'),userids:c.req.queries('userids')??[],add_time:times?.[0]??''});
  return jsonOk(c,result);
 });
 registerWelcomeCrudRoutes(router,{
  adminAuth:ports.adminAuth,
  resolveScope:async c=>{
   const header=c.req.header('If-Welcome-Context'),match=header?.match(/^"([0-9a-f]{64})"$/);
   if(!match)throw new ValidateException('缺少欢迎语配置上下文');
   const scope=await ports.resolveScope(c);
   if(match[1]!==key(ports,scope))throw new ValidateException('欢迎语配置已变化，请重新核实提交结果');
   return scope;
  },
  readWelcome:ports.readWelcome,
  writeWelcome:ports.writeWelcome,
 });
}
