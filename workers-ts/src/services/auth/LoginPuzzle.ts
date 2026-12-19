import { createHmac } from 'node:crypto';
import type { Env } from '@/env';
import { getRedis } from '@/utils/cache';
import { RateLimitException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { loginPuzzleImage } from './LoginPuzzleImage';

type PuzzleEnv = Env & {ADMIN_LOGIN_CAPTCHA?:string; SUPPLIER_LOGIN_CAPTCHA?:string};
const unavailable = () => new ServiceUnavailableException('滑块验证暂不可用');
const invalid = () => new ValidateException('请重新完成滑块验证');
const uuid = (value:unknown):value is string => typeof value === 'string'
  && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(value);

type State = {expires:number;target:number};
async function store(env:Env,key:string,seconds:number,target:number) {
  try {
    const redis = getRedis(env);
    const state:State = {expires:Date.now()+seconds*1000,target};
    if (!redis || await redis.set(key,state,{nx:true,ex:seconds}) !== 'OK') throw unavailable();
  } catch {throw unavailable();}
}
async function take(env:Env,key:string) {
  let state:State|null;
  try {
    const redis = getRedis(env);
    if (!redis) throw unavailable();
    state = await redis.getdel<State>(key);
  } catch {throw unavailable();}
  if (!state || !Number.isSafeInteger(state.expires) || state.expires <= Date.now() || !Number.isInteger(state.target)) throw invalid();
  return state.target;
}

// The caller selects the surface at registration. Neither the request path
// nor a client-controlled field can select another application's policy.
function loginPuzzle(surface: 'admin' | 'supplier') {
  function enabled(env:PuzzleEnv) {
    const policy = surface === 'admin' ? env.ADMIN_LOGIN_CAPTCHA : env.SUPPLIER_LOGIN_CAPTCHA;
    if (policy === undefined || policy === 'off') return false;
    if (policy !== 'blockPuzzle') throw unavailable();
    return true;
  }

  // No raw browser identifiers, account or network address in Redis keys.
  // Challenge, proof and rate-limit namespaces are independent of token buckets.
  function identity(env:Env,request:Request,client:string) {
    if (!env.APP_KEY || !env.UPSTASH_REDIS_URL || !env.UPSTASH_REDIS_TOKEN) throw unavailable();
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const agent = request.headers.get('user-agent') ?? '';
    const tag = (...parts:string[]) => createHmac('sha256',env.APP_KEY)
      .update('cinashop.' + surface + '.login-puzzle.v1\0').update(JSON.stringify(parts)).digest('hex');
    return {
      source:tag('source',ip),
      puzzle:(token:string) => surface+'-puzzle:' + tag('challenge',ip,agent,client,token),
      proof:(token:string,account:string) => surface+'-puzzle-proof:' + tag('proof',ip,agent,client,token,account),
    };
  }

  async function limit(env:Env,source:string,action:'issue'|'check') {
    let decision;
    try {
      decision = await env.TOKEN_BUCKET.getByName(surface+'-puzzle:'+source).consumeRateLimit([{key:action,limit:12}],60);
    } catch {throw unavailable();}
    if (decision.allowed !== true) throw new RateLimitException('滑块验证过于频繁，请稍后重试',60,false);
  }

  async function issue(env:Env,request:Request,query:URLSearchParams) {
    const client = query.get('clientUid');
    if (!enabled(env) || query.size!==2 || !uuid(client) || query.get('captchaType')!=='blockPuzzle') throw invalid();
    const id = identity(env,request,client);
    await limit(env,id.source,'issue');
    const token = crypto.randomUUID();
    const {target,...images} = await loginPuzzleImage();
    await store(env,id.puzzle(token),120,target);
    return {captchaType:'blockPuzzle',token,...images,expires_in:120};
  }

  async function check(env:Env,request:Request,body:Record<string,unknown>) {
    const {clientUid,token,captchaType,account,pointJson} = body;
    if (!enabled(env) || Object.keys(body).length!==5 || !uuid(clientUid) || !uuid(token)
      || captchaType!=='blockPuzzle' || typeof account!=='string' || !account.trim() || account.length>64
      || typeof pointJson!=='string' || pointJson.length>64) throw invalid();
    const id = identity(env,request,clientUid);
    await limit(env,id.source,'check');
    // One attempt, even for a malformed coordinate or an incorrect placement.
    const target = await take(env,id.puzzle(token));
    let point;
    try { point = parseLevelActivationJson(pointJson) as {x:number;y:number}; }
    catch { throw invalid(); }
    if (!point || Object.keys(point).length!==2 || point.y!==0 || !Number.isInteger(point.x)
      || target<55 || target>255 || Math.abs(point.x-target)>3) throw invalid();
    const proof = crypto.randomUUID();
    await store(env,id.proof(proof,account.trim()),60,0);
    return {captchaVerification:clientUid+'.'+proof,expires_in:60};
  }

  async function consume(env:Env,request:Request,account:string) {
    if (!enabled(env)) return;
    const parts = request.headers.get('X-Login-Captcha')?.split('.');
    if (!parts || parts.length!==2 || !uuid(parts[0]) || !uuid(parts[1])) throw invalid();
    if (await take(env,identity(env,request,parts[0]).proof(parts[1],account))!==0) throw invalid();
  }

  return { enabled, issue, check, consume };
}

export const adminPuzzle = loginPuzzle('admin');
export const supplierPuzzle = loginPuzzle('supplier');
