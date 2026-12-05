import type {Hono,MiddlewareHandler} from 'hono';
import type {Env,AppVariables} from '@/env';
import type {Container} from '@/lib/di';
import {ValidateException} from '@/utils/errors';
import {jsonOk} from '@/utils/json';
import type {WelcomeHttpContext} from './WelcomeCrudHttp';
import type {OutcomeReceipt,RecoveryIdentity} from '@/services/work/WelcomeOutcomeGateway';
type App={Bindings:Env;Variables:AppVariables};
export interface WelcomeOutcomeHttpPorts {
 adminAuth:MiddlewareHandler<App>;
 resolveRecoveryCorp(c:WelcomeHttpContext):Promise<string>;
 recoveryContext(c:WelcomeHttpContext,container:Container,corpId:string):Promise<RecoveryIdentity>;
 readOutcome(c:WelcomeHttpContext,container:Container,corpId:string,requestId:string,fingerprint:string):Promise<OutcomeReceipt>;
}
function identity(c:WelcomeHttpContext):Container{const a=c.get('adminId'),v=c.get('socketAuthVersion'),e=c.get('socketTokenExp'),container=c.get('container');if(typeof a!=='number'||!Number.isSafeInteger(a)||a<1||typeof v!=='string'||!v||typeof e!=='number'||!Number.isSafeInteger(e)||e<1||!container)throw new ValidateException('管理员身份无效');return container;}
/** Register before /work/welcome/:id. These endpoints are observations only:
 * neither a missing record nor a receipt is a provider/write retry permit. */
export function registerWelcomeOutcomeRoutes(router:Hono<App>,ports:WelcomeOutcomeHttpPorts):void{
 router.get('/work/welcome/recovery-context',ports.adminAuth,async c=>{c.header('Cache-Control','private, no-store');const db=identity(c),corp=await ports.resolveRecoveryCorp(c);const r=await ports.recoveryContext(c,db,corp);if(r.version!==1||r.kind!=='welcome-recovery-context'||r.actorId!==c.get('adminId')||r.corpId!==corp||r.authorization!=='HOLD'||Object.keys(r).sort().join(',')!=='actorId,authorization,corpId,kind,version')throw new ValidateException('欢迎语恢复上下文不可用');return jsonOk(c,r);});
 router.post('/work/welcome/outcome',ports.adminAuth,async c=>{c.header('Cache-Control','private, no-store');const db=identity(c);let raw:unknown;try{raw=await c.req.json();}catch{throw new ValidateException('恢复请求无效');}if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new ValidateException('恢复请求无效');const x=raw as Record<string,unknown>;if(Object.keys(x).sort().join(',')!=='fingerprint,requestId'||typeof x.requestId!=='string'||!/^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.test(x.requestId)||typeof x.fingerprint!=='string'||!/^[0-9a-f]{64}$/.test(x.fingerprint))throw new ValidateException('恢复请求无效');const requestId=x.requestId,fingerprint=x.fingerprint,corp=await ports.resolveRecoveryCorp(c);return jsonOk(c,await ports.readOutcome(c,db,corp,requestId,fingerprint));});
}
