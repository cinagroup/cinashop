import type {Hono,MiddlewareHandler} from 'hono';
import type {Env,AppVariables} from '@/env';
import {ValidateException} from '@/utils/errors';
import {jsonOk} from '@/utils/json';
import type {readContactActionHistory} from '@/services/work/ContactActionHistoryGateway';
import type {WelcomeHttpContext} from './WelcomeCrudHttp';
type App={Bindings:Env;Variables:AppVariables};
export interface ContactActionHistoryHttpPorts{adminAuth:MiddlewareHandler<App>;readHistory:typeof readContactActionHistory}
const bad=():never=>{throw new ValidateException('审计历史读取请求无效');};
function identity(c:WelcomeHttpContext){const id=c.get('adminId'),version=c.get('socketAuthVersion'),exp=c.get('socketTokenExp'),db=c.get('container');if(typeof id!=='number'||!Number.isSafeInteger(id)||id<1||typeof version!=='string'||!version||typeof exp!=='number'||!Number.isSafeInteger(exp)||exp<1||!db)return bad();return db;}
/** New, partial receipt-only endpoint. Literal selection and context/key headers
 * compare observations; the real gateway derives corp and rechecks live manage.
 * Neither a known action ID nor an unbound legacy audit row authorizes access. */
export function registerContactActionHistoryRoutes(router:Hono<App>,ports:ContactActionHistoryHttpPorts):void {
 router.get('/work/contact_action/:id/audit-history',ports.adminAuth,async c=>{
  c.header('Cache-Control','private, no-store');const db=identity(c),idText=c.req.param('id');if(!/^[1-9][0-9]{0,9}$/.test(idText))return bad();const id=Number(idText);if(!Number.isSafeInteger(id)||id>2147483647)return bad();
  const url=new URL(c.req.raw.url);if(url.pathname!==`/adminapi/work/contact_action/${idText}/audit-history`||url.hash!=='')return bad();
  const keys=[...url.searchParams.keys()];if(keys.length!==3||keys.some(k=>!['page','limit','coverage'].includes(k))||['page','limit','coverage'].some(k=>url.searchParams.getAll(k).length!==1)||url.searchParams.get('coverage')!=='decision-receipts-only')return bad();
  const num=(name:'page'|'limit',max:number)=>{const text=url.searchParams.get(name)??'';if(!/^[1-9][0-9]*$/.test(text))return bad();const n=Number(text);if(!Number.isSafeInteger(n)||n>max)return bad();return n;};
  const context=c.req.header('If-Contact-Action-Context')?.match(/^"([0-9a-f]{64})"$/),actionKey=c.req.header('If-Contact-Action-Key');if(!context||!actionKey||!/^[0-9a-f]{64}$/.test(actionKey))return bad();
  return jsonOk(c,await ports.readHistory(c,db,{actionId:id,actionKey,scopeKey:context[1]!,page:num('page',100000),limit:num('limit',100),coverage:'decision-receipts-only'}));
 });
}
