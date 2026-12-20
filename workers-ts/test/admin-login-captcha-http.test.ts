import { inflateSync } from 'node:zlib';
import { build } from 'esbuild';
import { Hono } from 'hono';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { errorHandler } from '@/middleware/error';
import { supplierapiRoutes } from '@/routes/supplierapi';
import * as codes from '@/services/auth/LoginCodeImage';
import { SupplierService } from '@/services/supplier/SupplierService';
import { adminapiRoutes } from '@/routes/adminapi';
import { apiRoutes } from '@/routes';
import { AdminAuthService } from '@/services/admin/AdminAuthService';
import { ValidateException } from '@/utils/errors';

type Entry = {expires:number;target:number};
const states = new Map<string,Entry>();
const redis = {
  set:vi.fn(async (key:string,state:Entry,options:{nx:boolean;ex:number})=>{
    if (!options.nx || states.has(key)) return null;
    states.set(key,state);
    return 'OK';
  }),
  getdel:vi.fn(async (key:string)=>{
    const state = states.get(key);
    states.delete(key);
    return state ?? null;
  }),
};
vi.mock('@/utils/cache',async orig=>({...await orig<typeof import('@/utils/cache')>(),getRedis:()=>redis}));
const app = new Hono<AppHonoEnv>();
app.onError(errorHandler);
app.route('/adminapi',adminapiRoutes);
app.route('/api',apiRoutes);
app.route('/supplierapi',supplierapiRoutes);
const consume = vi.fn(async ()=>({allowed:true,resetAt:Date.now()+60000}));
const env = {
  APP_KEY:'synthetic-key',UPSTASH_REDIS_URL:'https://redis.invalid',UPSTASH_REDIS_TOKEN:'fake',
  ADMIN_LOGIN_CAPTCHA:'blockPuzzle',TOKEN_BUCKET:{getByName:()=>({consumeRateLimit:consume})},
} as unknown as Env & {ADMIN_LOGIN_CAPTCHA?:string};
const credentials = {account:' operator ',pwd:'synthetic-only'};
const identity = {'user-agent':'Synthetic','CF-Connecting-IP':'192.0.2.4'};
const captchaType = 'blockPuzzle', clientUid = crypto.randomUUID();
const challenge = '/adminapi/ajcaptcha?'+new URLSearchParams({captchaType,clientUid});
const policy = '/adminapi/is_captcha', check = '/adminapi/ajcheck';
const login = '/adminapi/login', alias = '/api/admin/login';
const auth = AdminAuthService.prototype;
beforeEach(()=>{
  states.clear();
  vi.spyOn(SupplierService.prototype,'login').mockResolvedValue({token:'supplier'} as Awaited<ReturnType<typeof SupplierService.prototype.login>>);
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Network forbidden'));
  vi.spyOn(auth,'login').mockResolvedValue({token:'signed'} as Awaited<ReturnType<typeof auth.login>>);
});
afterEach(()=>{ vi.restoreAllMocks();vi.clearAllMocks(); });
function send(url:string,body?:unknown,headers:Record<string,string>={},bindings:Env=env) {
  return app.request('https://api.example'+url,{
    method:body===undefined?'GET':'POST',headers:{...identity,'content-type':'application/json',...headers},
    body:typeof body==='string'?body:JSON.stringify(body),
  },bindings);
}
async function call(...args:Parameters<typeof send>) {
  const res = await send(...args);
  expect(res.headers.get('cache-control')).toContain('no-store');
  expect(res.headers.has('set-cookie')).toBe(false);
  const result = await res.json<{status:number;data:Record<string,string>}>();
  if (result.status!==200) expect(result.data).toBeNull();
  return result;
}
async function issue() {
  const {data,status} = await call(challenge);
  expect(status).toBe(200);
  expect(Object.keys(data).sort()).toEqual(['captchaType','expires_in','jigsawImageBase64','originalImageBase64','token']);
  const [key,state,options] = redis.set.mock.calls.at(-1)!;
  expect(key).toMatch(/^admin-puzzle:[0-9a-f]{64}$/);
  expect(options).toEqual({nx:true,ex:120});
  return {captchaType,clientUid,token:data.token,account:credentials.account,pointJson:JSON.stringify({x:state.target,y:0})};
}
async function proof() {
  const {data} = await call(check,await issue());
  const [key,state,options] = redis.set.mock.calls.at(-1)!;
  expect(key).toMatch(/^admin-puzzle-proof:[0-9a-f]{64}$/);
  expect(state.target).toBe(0);
  expect(options).toEqual({nx:true,ex:60});
  return {'X-Login-Captcha':data.captchaVerification};
}

it('keeps the original off policy, source and account limits, and rejects an unknown policy',async()=>{
  for (const ADMIN_LOGIN_CAPTCHA of [undefined,'off']) {
    const off = {...env,ADMIN_LOGIN_CAPTCHA};
    expect((await call(policy,{}, {},off)).data).toEqual({is_captcha:false});
    expect((await call(challenge,undefined,{},off)).status).not.toBe(200);
    expect((await call(login,credentials,{},off)).status).toBe(200);
  }
  expect(consume).toHaveBeenCalledTimes(4);
  expect(redis.set).not.toHaveBeenCalled();
  expect((await call(policy,{})).data).toEqual({is_captcha:true});
  const bad = {...env,ADMIN_LOGIN_CAPTCHA:'unsupported'};
  expect((await send(policy,{},{},bad)).status).toBe(503);
  expect((await send(alias,credentials,{},bad)).status).toBe(503);
  expect(auth.login).toHaveBeenCalledTimes(2);
});

it('renders two local PNGs in a fixed coordinate space and returns no answer',async()=>{
  const {data} = await call(challenge);
  expect(data).toMatchObject({captchaType,expires_in:120});
  for (const [encoded,width] of [[data.originalImageBase64,310],[data.jigsawImageBase64,48]] as const) {
    const png = Buffer.from(encoded,'base64');
    expect(png.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([width,155]);
    const pixels = inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
    expect(pixels.length).toBe((width*4+1)*155);
    expect(pixels.includes(255)).toBe(true);
  }
  expect(fetch).not.toHaveBeenCalled();
});

it('rejects malformed, repeated, cross-site, prefetched and overlong inputs before issuing state',async()=>{
  expect((await app.request(challenge,{method:'HEAD'},env)).status).toBe(405);
  for (const url of [challenge+'&clientUid='+clientUid,challenge+'&admin=1',challenge.replace(clientUid,'x')])
    expect((await call(url)).status).not.toBe(200);
  for (const h of ['sec-fetch-site','purpose','x-admin-id','x-method-override'])
    expect((await call(challenge,undefined,{[h]:'other'})).status).not.toBe(200);
  for (const body of ['{"token":1,"token":2}', ' '.repeat(1025), 'null', '[]'])
    expect((await call(check,body)).status).not.toBe(200);
  expect(consume).not.toHaveBeenCalled();
  expect(states.size).toBe(0);
});

it('consumes incorrect and duplicate coordinates once, rejects expired state and binds the browser',async()=>{
  for (const pointJson of ['{"x":0,"y":0}','{"x":91,"x":92,"y":0}','{"x":96.5,"y":1}','null']) {
    const body = await issue();
    expect((await call(check,{...body,pointJson})).status).not.toBe(200);
    expect((await call(check,body)).status).not.toBe(200);
  }
  const body = await issue();
  expect((await call(check,{...body,clientUid:crypto.randomUUID()})).status).not.toBe(200);
  expect((await call(check,body,{'user-agent':'Other'})).status).not.toBe(200);
  expect((await call(check,body,{'CF-Connecting-IP':'192.0.2.9'})).status).not.toBe(200);
  redis.set.mock.calls.at(-1)![1].expires = Date.now()-1;
  expect((await call(check,body)).status).not.toBe(200);
  expect(states.size).toBe(0);
});

it('requires one proof per password attempt across both login aliases, including concurrent requests',async()=>{
  for (const path of [login,alias]) expect((await call(path,credentials)).status).not.toBe(200);
  const headers = await proof();
  expect((await call(login,{...credentials,account:'other'},headers)).status).not.toBe(200);
  expect((await call(alias,credentials,{...headers,'user-agent':'Other'})).status).not.toBe(200);
  expect(auth.login).not.toHaveBeenCalled();
  const results = await Promise.all([login,alias].map(path=>call(path,credentials,headers)));
  expect(results.filter(row=>row.status===200)).toHaveLength(1);
  expect(auth.login).toHaveBeenCalledWith('operator',credentials.pwd);
  const expired = await proof();
  redis.set.mock.calls.at(-1)![1].expires = 1;
  expect((await call(login,credentials,expired)).status).not.toBe(200);
  const retry = await proof();
  vi.mocked(auth.login).mockRejectedValueOnce(new ValidateException('登录失败'));
  for (const path of [alias,login]) expect((await call(path,credentials,retry)).status).not.toBe(200);
  expect(auth.login).toHaveBeenCalledTimes(2);
});

it('fails closed for missing storage, rejected limits, and failed atomic writes and reads',async()=>{
  expect((await send(challenge,undefined,{},{...env,UPSTASH_REDIS_TOKEN:''})).status).toBe(503);
  consume.mockResolvedValueOnce({allowed:false,resetAt:Date.now()+5000});
  expect((await send(challenge)).status).toBe(429);
  expect(redis.set).not.toHaveBeenCalled();
  consume.mockRejectedValueOnce(Error('offline'));
  expect((await send(challenge)).status).toBe(503);
  redis.set.mockResolvedValueOnce(null);
  expect((await send(challenge)).status).toBe(503);
  const body = await issue();
  redis.set.mockRejectedValueOnce(Error('offline'));
  expect((await send(check,body)).status).toBe(503);
  const headers = await proof();
  redis.getdel.mockRejectedValueOnce(Error('offline'));
  expect((await send(login,credentials,headers)).status).toBe(503);
  expect(auth.login).not.toHaveBeenCalled();
});

it('passes the real browser client through Pages and the Worker without putting a password in verification',async()=>{
  async function load<T>(entry:string,request?:unknown):Promise<T> {
    const bundle = await build({entryPoints:['../view/admin-ts/'+entry],bundle:true,
      external:['@/utils/request'],write:false,platform:'node',format:'cjs'});
    const module = {exports:{} as T};
    new Function('module','require',bundle.outputFiles[0].text)(module,(name:string)=>{
      expect(name).toBe('@/utils/request');
      return request;
    });
    return module.exports;
  }
  const pages = await load<{onRequest(context:{request:Request;env:{WORKERS_API:string}}):Promise<Response>}>('functions/adminapi/[[path]].ts');
  const targets:string[] = [];
  let bindings:Env=env;
  vi.mocked(fetch).mockImplementation(async(input,options)=>{
    const url = new URL(String(input));
    expect(url.origin).toBe('https://api.example');
    targets.push(url.pathname);
    expect(options?.redirect).toBe('manual');
    const request = new Request(url,{...options,duplex:'half'} as RequestInit);
    if (url.pathname!==alias) expect(await request.clone().text()).not.toContain(credentials.pwd);
    return app.fetch(request,bindings);
  });
  function route(path:string,body?:unknown,headers?:Record<string,string>) {
    return pages.onRequest({request:new Request('https://admin.example/adminapi'+path,{
      method:body===undefined?'GET':'POST',body:JSON.stringify(body),
      headers:{...identity,'content-type':'application/json',...headers},
    }),env:{WORKERS_API:'https://api.example/'}});
  }
  const client = await load<{
    captchaEnabled(signal:AbortSignal):Promise<boolean>;
    loginCaptchaMode(signal:AbortSignal):Promise<'imageCode'|'blockPuzzle'>;
    getPuzzle(client:string,signal:AbortSignal,mode?:string):Promise<{token:string}>;
    verifyPuzzle(client:string,token:string,account:string,x:number|string,signal:AbortSignal):Promise<string>;
    apiVerifiedLogin(account:string,pwd:string,proof:string):Promise<{token:string}>;
  }>('src/api/loginCaptcha.ts',{
    get:(path:string,{params}:{params:Record<string,string>})=>route(path+'?'+new URLSearchParams(params)),
    post:(path:string,body:unknown,options:{headers?:Record<string,string>})=>route(path,body,options.headers),
    getData:async (pending:Promise<Response>)=>{
      const result = await (await pending).json<{status:number;data:unknown}>();
      expect(result.status).toBe(200);
      return result.data;
    },
  });
  const {signal} = new AbortController();
  expect(await client.captchaEnabled(signal)).toBe(true);
  const puzzle = await client.getPuzzle(clientUid,signal);
  const x = redis.set.mock.calls.at(-1)![1].target;
  const proof = await client.verifyPuzzle(clientUid,puzzle.token,credentials.account,x,signal);
  expect(await client.apiVerifiedLogin(credentials.account,credentials.pwd,proof)).toEqual({token:'signed'});
  expect(targets).toEqual([policy,'/adminapi/ajcaptcha',check,alias]);
  targets.length=0;
  bindings=imageEnv;
  vi.spyOn(codes,'newLoginDigits').mockReturnValue('012309');
  const mode=await client.loginCaptchaMode(signal);
  expect(mode).toBe('imageCode');
  const image=await client.getPuzzle(clientUid,signal,mode);
  const accepted=await client.verifyPuzzle(clientUid,image.token,credentials.account,'012309',signal);
  expect(await client.apiVerifiedLogin(credentials.account,credentials.pwd,accepted)).toEqual({token:'signed'});
  expect(targets).toEqual([policy,'/adminapi/captcha_pro',check,alias]);
  expect(states.size).toBe(0);
});

const supplierEnv = {...env,SUPPLIER_LOGIN_CAPTCHA:'blockPuzzle'};
const supplierLogin = '/supplierapi/login', supplierCheck = '/supplierapi/ajcheck';
const supplierChallenge = challenge.replace('/adminapi/','/supplierapi/');

it('supports separate platform and supplier policies without accepting a client-selected policy',async()=>{
  const path = '/supplierapi/is_captcha';
  expect((await call(path,{})).data).toEqual({is_captcha:false});
  expect((await call(supplierChallenge)).status).not.toBe(200);
  expect((await call(supplierLogin,credentials)).data).toEqual({token:'supplier'});
  const supplierOnly = {...supplierEnv,ADMIN_LOGIN_CAPTCHA:'off'};
  expect((await call(policy,{}, {},supplierOnly)).data).toEqual({is_captcha:false});
  expect((await call(path,{}, {},supplierOnly)).data).toEqual({is_captcha:true});
  expect((await call(supplierLogin,{...credentials,is_captcha:false}, {},supplierOnly)).status).not.toBe(200);
  expect((await send(supplierLogin,credentials,{}, {...supplierEnv,SUPPLIER_LOGIN_CAPTCHA:'broken'} as Env)).status).toBe(503);
  expect(SupplierService.prototype.login).toHaveBeenCalledTimes(1);
  expect(auth.login).not.toHaveBeenCalled();
});

it('isolates both challenge and login proof across surfaces even for identical browser, key, IP and account',async()=>{
  const body = await issue();
  expect((await call(supplierCheck,body,{},supplierEnv)).status).not.toBe(200);
  const proof = (await call(check,body)).data.captchaVerification;
  const headers = {'X-Login-Captcha':proof};
  expect((await call(supplierLogin,credentials,headers,supplierEnv)).status).not.toBe(200);
  expect((await call(login,credentials,headers,supplierEnv)).status).toBe(200);
  const {data} = await call(supplierChallenge,undefined,{},supplierEnv);
  const [key,state] = redis.set.mock.calls.at(-1)!;
  expect(key).toMatch(/^supplier-puzzle:[a-f0-9]{64}$/);
  const answer = {...body,token:data.token,pointJson:JSON.stringify({x:state.target,y:0})};
  expect((await call(check,answer)).status).not.toBe(200);
  const proofs = await Promise.all([1,2].map(()=>call(supplierCheck,answer,{},supplierEnv)));
  expect(proofs.filter(r=>r.status===200)).toHaveLength(1);
  expect(redis.set.mock.calls.at(-1)![0]).toMatch(/^supplier-puzzle-proof:[a-f0-9]{64}$/);
  const verified = {'X-Login-Captcha':proofs.find(r=>r.status===200)!.data.captchaVerification};
  expect((await call(alias,credentials,verified)).status).not.toBe(200);
  expect((await call(supplierLogin,{...credentials,account:'different'},verified,supplierEnv)).status).not.toBe(200);
  expect(SupplierService.prototype.login).not.toHaveBeenCalled();
  const results = await Promise.all([1,2].map(()=>call(supplierLogin,credentials,verified,supplierEnv)));
  expect(results.filter(r=>r.status===200)).toHaveLength(1);
  expect(SupplierService.prototype.login).toHaveBeenCalledTimes(1);
  expect(auth.login).toHaveBeenCalledTimes(1);
  expect(states.size).toBe(0);
});

it('passes the actual supplier login client and proof through the HTTP handlers with no password in checks',async()=>{
  const {signal} = new AbortController();
  type Puzzle = {token:string;clientUid:string};
  type Client = {
    loadLoginPuzzle(signal:AbortSignal):Promise<Puzzle>;
    verifyLoginPuzzle(puzzle:Puzzle,account:string,x:number|string,signal:AbortSignal):Promise<string>;
    login(account:string,pwd:string,proof:string):Promise<{token:string}>;
  };
  const bundle = await build({stdin:{contents:"export * from './loginCaptcha'; export {login} from './supplier';",
    resolveDir:process.cwd()+'/../view/supplier-ts/src/api',loader:'ts'},bundle:true,
    external:['./http','@/*'],define:{'import.meta.env.DEV':'false'},write:false,platform:'node',format:'cjs'});
  const module = {exports:{} as Client};
  const paths:string[] = [];
  let bindings:Env=supplierEnv;
  new Function('module','require',bundle.outputFiles[0].text)(module,(name:string)=>{
    if (name.startsWith('@/')) return {};
    expect(name).toBe('./http');
    return {apiRequest:async ({method,url,data,headers,params}:{method:string;url:string;data:unknown;
      headers?:Record<string,string>;params?:Record<string,string>})=>{
      paths.push(method+' '+url);
      if (url!=='/login') expect(JSON.stringify(data ?? {})).not.toContain(credentials.pwd);
      const result = await call('/supplierapi'+url+(params?'?'+new URLSearchParams(params):''),data,headers,bindings);
      expect(result.status).toBe(200);
      return result.data;
    }};
  });
  const api = module.exports;
  const puzzle = await api.loadLoginPuzzle(signal);
  const x = redis.set.mock.calls.at(-1)![1].target;
  const proof = await api.verifyLoginPuzzle(puzzle,credentials.account,x,signal);
  expect(await api.login(credentials.account,credentials.pwd,proof)).toEqual({token:'supplier'});
  expect(paths).toEqual(['POST /is_captcha','GET /ajcaptcha','POST /ajcheck','POST /login']);
  paths.length=0;
  bindings=imageEnv;
  vi.spyOn(codes,'newLoginDigits').mockReturnValue('013509');
  const image=await api.loadLoginPuzzle(signal);
  const accepted=await api.verifyLoginPuzzle(image,credentials.account,'013509',signal);
  expect(await api.login(credentials.account,credentials.pwd,accepted)).toEqual({token:'supplier'});
  expect(paths).toEqual(['POST /is_captcha','GET /captcha_store','POST /ajcheck','POST /login']);
  expect(fetch).not.toHaveBeenCalled();
});

const imageEnv={...supplierEnv,ADMIN_LOGIN_CAPTCHA:'imageCode',SUPPLIER_LOGIN_CAPTCHA:'imageCode'};
const adminImage='/adminapi/captcha_pro?clientUid='+clientUid, supplierImage='/supplierapi/captcha_store?clientUid='+clientUid;
async function imageBody(path=adminImage) {
  const {status,data}=await call(path,undefined,{},imageEnv);
  expect(status).toBe(200);
  expect(Object.keys(data).sort()).toEqual(['captchaType','expires_in','originalImageBase64','token']);
  expect(data).toMatchObject({captchaType:'imageCode',expires_in:120});
  const png=Buffer.from(data.originalImageBase64,'base64');
  expect(png.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
  expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([180,52]);
  const pixels=inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
  expect(pixels.length).toBe(721*52);
  for(let digit=0; digit<6; digit++){
    let dark=0;
    for(let y=0;y<52;y++)for(let x=digit*30;x<(digit+1)*30;x++)if(pixels[721*y+4*x+1]<80)dark++;
    expect(dark).toBeGreaterThan(80);
  }
  const [key,state,options]=redis.set.mock.calls.at(-1)!;
  expect(key).toMatch(path===adminImage?/^admin-image:[a-f0-9]{64}$/:/^supplier-image:[a-f0-9]{64}$/);
  expect(state.target).toMatch(/^[a-f0-9]{64}$/);
  expect(options).toEqual({nx:true,ex:120});
  return {clientUid,token:data.token,captchaType:'imageCode',account:credentials.account,code:'026913'};
}

it('renders distinct local images and issues no challenge for disabled, wrong-mode, cross-site or malformed requests',async()=>{
  for(const path of [adminImage,supplierImage]){
    expect((await call(path,undefined,{},supplierEnv)).status).not.toBe(200);
    expect((await app.request(path,{method:'HEAD'},imageEnv)).status).toBe(405);
    for(const url of [path.split('?')[0],path+'&clientUid='+clientUid,path+'&id=2',path+'x'])
      expect((await call(url,undefined,{},imageEnv)).status).not.toBe(200);
    for(const h of ['Sec-Fetch-Site','Sec-Fetch-Dest','Purpose','X-Purpose','X-Store-Id','X-Admin-Id','Range'])
      expect((await call(path,undefined,{[h]:'other'},imageEnv)).status).not.toBe(200);
  }
  expect((await call(challenge,undefined,{},imageEnv)).status).not.toBe(200);
  expect(redis.set).not.toHaveBeenCalled();
  expect(consume).not.toHaveBeenCalled();
  expect(codes.newLoginDigits()).toMatch(/^[0-9]{6}$/);
  const a=await imageBody(),b=await imageBody();
  expect(a.token).not.toBe(b.token);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([adminImage,supplierImage])('limits each challenge and consumes even malformed digits exactly once on %s',async path=>{
  vi.spyOn(codes,'newLoginDigits').mockReturnValue('026913');
  const verify=path===adminImage?check:supplierCheck;
  consume.mockResolvedValueOnce({allowed:false,resetAt:Date.now()+5000});
  expect((await send(path,undefined,{},imageEnv)).status).toBe(429);
  expect(states.size).toBe(0);
  for(const code of ['026918',26913,'26913','０２６９１３','026913 ',null]){
    const body=await imageBody(path);
    expect((await call(verify,{...body,code},{},imageEnv)).status).not.toBe(200);
    expect((await call(verify,body,{},imageEnv)).status).not.toBe(200);
  }
  const expired=await imageBody(path);
  redis.set.mock.calls.at(-1)![1].expires=1;
  expect((await call(verify,expired,{},imageEnv)).status).not.toBe(200);
  redis.set.mockRejectedValueOnce(Error('offline'));
  expect((await send(path,undefined,{},imageEnv)).status).toBe(503);
  expect(states.size).toBe(0);
});

it('binds image answers and proofs to browser, actor, surface and policy across competing login requests',async()=>{
  vi.spyOn(codes,'newLoginDigits').mockReturnValue('026913');
  const slide=await proof();
  expect((await call(alias,credentials,slide,imageEnv)).status).not.toBe(200);
  for(const [path,verify,other,signIn,different] of [
    [adminImage,check,supplierCheck,alias,supplierLogin],
    [supplierImage,supplierCheck,check,supplierLogin,login],
  ]){
    const body=await imageBody(path);
    expect((await call(other,body,{},imageEnv)).status).not.toBe(200);
    expect((await call(verify,body,{'user-agent':'other'},imageEnv)).status).not.toBe(200);
    expect((await call(verify,body,{'CF-Connecting-IP':'192.0.2.8'},imageEnv)).status).not.toBe(200);
    expect((await call(verify,{...body,clientUid:crypto.randomUUID()},{},imageEnv)).status).not.toBe(200);
    const answers=await Promise.all([1,2].map(()=>call(verify,body,{},imageEnv)));
    const successful=answers.filter(answer=>answer.status===200);
    expect(successful).toHaveLength(1);
    const headers={'X-Login-Captcha':successful[0].data.captchaVerification};
    expect(redis.set.mock.calls.at(-1)![2]).toEqual({nx:true,ex:60});
    expect((await call(signIn,credentials,headers,supplierEnv)).status).not.toBe(200);
    expect((await call(different,credentials,headers,imageEnv)).status).not.toBe(200);
    expect((await call(signIn,{...credentials,account:'wrong'},headers,imageEnv)).status).not.toBe(200);
    const results=await Promise.all([1,2].map(()=>call(signIn,credentials,headers,imageEnv)));
    expect(results.filter(r=>r.status===200)).toHaveLength(1);
  }
  expect(auth.login).toHaveBeenCalledTimes(1);
  expect(SupplierService.prototype.login).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
});
