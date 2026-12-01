import type { Context, Hono, MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '@/env';
import type { Container } from '@/lib/di';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type App = { Bindings: Env; Variables: AppVariables };
export type WelcomeHttpContext = Context<App>;
export type WelcomeWriteCommand = Readonly<{
  operation: 'create' | 'update' | 'delete'; requestId: string;
  welcomeId: number; expectedRevision: number; wireText: string; body?: Record<string, unknown>;
}>;
export type WelcomeReceipt = Readonly<{
  version: 1; kind: 'written' | 'replayed'; operation: 'create' | 'update' | 'delete';
  requestId: string; welcomeId: number; revision: number; ownerDigest: string; authorization: 'HOLD';
}>;
export type WelcomeDetail = Readonly<{
  version: 1; kind: 'welcome'; welcomeId: number; revision: number; ownerDigest: string;
  data: { type: unknown; content: unknown; attachments: unknown; userids: unknown; sort: unknown };
  authorization: 'HOLD';
}>;
export interface WelcomeCrudHttpPorts<Scope> {
  /** Must be the real Admin authentication boundary; not supplied by the request. */
  adminAuth: MiddlewareHandler<App>;
  /** Trusted server-owned corp resolver; must not derive authority from input body. */
  resolveScope: (c: WelcomeHttpContext) => Promise<Scope>;
  writeWelcome: (c: WelcomeHttpContext, container: Container, scope: Scope, command: WelcomeWriteCommand) => Promise<WelcomeReceipt>;
  readWelcome: (c: WelcomeHttpContext, container: Container, scope: Scope, welcomeId: number) => Promise<WelcomeDetail>;
}
const forbidden = new Set(['id','welcomeId','welcome_id','actor','actorId','actor_id','adminId','admin_id','corp','corpId','corp_id','requestId','request_id','expectedRevision','expected_revision']);
function positive(value: string | undefined): number {
  if (!value || !/^[1-9][0-9]{0,9}$/.test(value)) throw new ValidateException('欢迎语编号或版本无效');
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number > 2147483647) throw new ValidateException('欢迎语编号或版本无效');
  return number;
}
function revision(c: WelcomeHttpContext): number {
  const value = c.req.header('If-Match');
  const match = value?.match(/^"([1-9][0-9]{0,9})"$/);
  return positive(match?.[1]);
}
function requestId(c: WelcomeHttpContext): string {
  const key = c.req.header('Idempotency-Key');
  if (typeof key !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)) throw new ValidateException('缺少有效幂等键');
  return key;
}
async function body(c: WelcomeHttpContext): Promise<{value:Record<string,unknown>;text:string}> {
  let value: unknown, text: string;
  try { text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await c.req.arrayBuffer()); value = JSON.parse(text); } catch { throw new ValidateException('请求数据格式错误'); }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new ValidateException('请求数据格式错误');
  const obj = value as Record<string, unknown>;
  if (Object.keys(obj).some(key => forbidden.has(key))) throw new ValidateException('请求不能指定身份或版本');
  return {value:obj,text};
}
/** Bind the logical client path to the fixed Hono route template and the
 * Web Request URL visible here. Reject dynamic mount prefixes and query strings;
 * proxies/raw TCP representations outside this runtime are not evidenced. */
function assertCanonicalWriteURL(c:WelcomeHttpContext,logicalPath:string,detail:boolean):void {
  const template=c.req.routePath,suffix=detail?'/work/welcome/:id':'/work/welcome';
  if(typeof template!=='string'||!template.endsWith(suffix))throw new ValidateException('欢迎语路径无效');
  const prefix=template.slice(0,-suffix.length);
  if(prefix!==''&&!/^(?:\/[A-Za-z0-9_-]+)+$/.test(prefix))throw new ValidateException('欢迎语路径无效');
  let url:URL;try{url=new URL(c.req.url);}catch{throw new ValidateException('欢迎语路径无效');}
  if(url.pathname!==prefix+logicalPath||url.search!==''||url.href.includes('?')||url.hash!=='')throw new ValidateException('欢迎语路径无效');
}
function wireContext(c:WelcomeHttpContext):string {const context=c.req.header('If-Welcome-Context');if(typeof context!=='string'||!/^"[0-9a-f]{64}"$/.test(context))throw new ValidateException('缺少欢迎语配置上下文');return context;}
function wire(context:string,method:'POST'|'PUT'|'DELETE',path:string,ifMatch:string|null,body:string|null):string {return JSON.stringify({version:1,method,path,context,ifMatch,body});}
function identity(c: WelcomeHttpContext): Container {
  const id = c.get('adminId'), auth = c.get('socketAuthVersion'), exp = c.get('socketTokenExp');
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || typeof auth !== 'string' || !auth || typeof exp !== 'number' || !Number.isSafeInteger(exp) || exp <= 0) {
    throw new ValidateException('管理员身份无效');
  }
  const container = c.get('container');
  if (!container) throw new ValidateException('管理员运行环境不可用');
  return container;
}
/** Register only after all route, role, transaction, legacy-data and recovery gates are commissioned. */
export function registerWelcomeCrudRoutes<Scope>(router: Hono<App>, ports: WelcomeCrudHttpPorts<Scope>): void {
  router.get('/work/welcome/:id', ports.adminAuth, async c => {
    c.header('Cache-Control', 'private, no-store');
    const welcomeId = positive(c.req.param('id'));
    const container = identity(c), scope = await ports.resolveScope(c);
    const detail = await ports.readWelcome(c, container, scope, welcomeId);
    if (detail.kind !== 'welcome' || detail.welcomeId !== welcomeId || !Number.isSafeInteger(detail.revision) || detail.revision < 1 || detail.revision > 2147483647) throw new ValidateException('欢迎语读取回执无效');
    c.header('ETag', `"${detail.revision}"`);
    return jsonOk(c, detail);
  });
  router.post('/work/welcome', ports.adminAuth, async c => {
    c.header('Cache-Control', 'private, no-store');
    if (c.req.header('If-Match') !== undefined) throw new ValidateException('创建不接受版本条件');
    assertCanonicalWriteURL(c,'/work/welcome',false);
    const key = requestId(c), container = identity(c), context=wireContext(c), payload = await body(c);
    const wireText=wire(context,'POST','/work/welcome',null,payload.text), scope = await ports.resolveScope(c);
    return jsonOk(c, await ports.writeWelcome(c, container, scope, { operation: 'create', requestId: key, welcomeId: 0, expectedRevision: 0, body: payload.value, wireText }));
  });
  router.put('/work/welcome/:id', ports.adminAuth, async c => {
    c.header('Cache-Control', 'private, no-store');
    const welcomeId = positive(c.req.param('id')), expectedRevision = revision(c), key = requestId(c), container = identity(c), context=wireContext(c), ifMatch=c.req.header('If-Match')!;
    assertCanonicalWriteURL(c,`/work/welcome/${welcomeId}`,true);
    const payload = await body(c), wireText=wire(context,'PUT',`/work/welcome/${welcomeId}`,ifMatch,payload.text), scope = await ports.resolveScope(c);
    return jsonOk(c, await ports.writeWelcome(c, container, scope, { operation: 'update', requestId: key, welcomeId, expectedRevision, body: payload.value, wireText }));
  });
  router.delete('/work/welcome/:id', ports.adminAuth, async c => {
    c.header('Cache-Control', 'private, no-store');
    const welcomeId = positive(c.req.param('id')), expectedRevision = revision(c), key = requestId(c), container = identity(c), context=wireContext(c), ifMatch=c.req.header('If-Match')!;
    assertCanonicalWriteURL(c,`/work/welcome/${welcomeId}`,true);
    if (c.req.raw.body !== null) throw new ValidateException('删除不接受请求体');
    const wireText=wire(context,'DELETE',`/work/welcome/${welcomeId}`,ifMatch,null), scope = await ports.resolveScope(c);
    return jsonOk(c, await ports.writeWelcome(c, container, scope, { operation: 'delete', requestId: key, welcomeId, expectedRevision, wireText }));
  });
}
