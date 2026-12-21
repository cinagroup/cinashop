import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { enterPrimaryStore, issueStoreLogin, storeLoginFailure } from '@/services/store/PrimaryStoreLogin';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';
import { managerOperationActor } from './StoreManagerOrderOperationController';

const invalid = () => new ValidateException('门店登录参数无效');
function check(request: Request) {
  if (/[?#]/u.test(request.url) || ['x-store-id','x-supplier-id','x-admin-id','x-user-id','x-merchant-id','x-tenant-id',
    'x-http-method','x-http-method-override','x-method-override','x-original-method','content-encoding','sec-websocket-protocol']
    .some(name=>request.headers.has(name))) throw invalid();
}

export async function entry(c: Context<AppHonoEnv>) {
  const request = c.req.raw, id = Number(c.req.param('id'));
  if (request.method !== 'GET') return c.body(null,405,{Allow:'GET'});
  check(request);
  if (request.body !== null || request.headers.has('transfer-encoding') || (request.headers.get('content-length')??'0')!=='0'
    || !Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw invalid();
  assertAdminConfirmation(request,'X-Admin-Confirmed','store-login:'+id);
  const actor = { id:c.get('adminId')??0, authVersion:c.get('socketAuthVersion')??'', expiresAt:c.get('socketTokenExp')??0 };
  return jsonOk(c,await issueStoreLogin(c.get('container'),c.env,actor,id).catch(storeLoginFailure));
}

export const privateLogin: MiddlewareHandler<AppHonoEnv> = async (c,next) => {
  c.header('Cache-Control','private, no-store');
  c.header('Pragma','no-cache');
  const req = c.req.raw;
  check(req);
  if (new URL(req.url).pathname !== '/api/store/manager/order/login'
    || ['Authorization','Authori-zation'].filter(key=>req.headers.has(key)).length !== 1
    || !/^application\/json(?:;\s*charset=utf-8)?$/iu.test(req.headers.get('content-type')??'')) throw invalid();
  await next();
};

export async function login(c: Context<AppHonoEnv>) {
  const actor = managerOperationActor(c);
  const raw = await readBoundedUtf8Text(c.req.raw,1024);
  let body: unknown;
  try { body = parseLevelActivationJson(raw); } catch { throw invalid(); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 2) throw invalid();
  const {code,password} = body as Record<string,unknown>;
  if (typeof code !== 'string' || !/^[1-9]\d{0,9}\.[a-zA-Z0-9_-]{32}$/u.test(code)
    || typeof password !== 'string' || !password.trim() || /[\p{Cc}\p{Cs}]/u.test(password)
    || Buffer.byteLength(password)>72) throw invalid();
  const id = Number(code.split('.')[0]);
  if (id > 2147483647) throw invalid();
  return jsonOk(c,await enterPrimaryStore(c.get('container'),c.env,actor,id,code,password).catch(storeLoginFailure));
}
