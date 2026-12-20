import { Hono } from 'hono';
import bcrypt from 'bcryptjs';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { adminAuthMiddleware } from '@/middleware/admin-auth';
import { errorHandler } from '@/middleware/error';
import { smsRecord, systemAdmin, systemLog } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { financeMemoryPostgres } from './helpers/financePostgres';

vi.mock('@/services/auth/LoginCodeImage',async original=>({
  ...await original<typeof import('@/services/auth/LoginCodeImage')>(),newLoginDigits:()=> '008251',
}));
const values=new Map<string,{tag?:string;target?:string|number;expires:number}>();
const sessions=new Map<string,{token:string}>();
const redis={
  set:vi.fn(async(key:string,state:{expires:number},opts:{nx:boolean;ex:number})=>{
    if(!opts.nx || opts.ex<=0 || values.has(key)) return null;
    values.set(key,state);
    return 'OK';
  }),
  getdel:vi.fn(async(key:string)=>{
    const state=values.get(key);
    values.delete(key);
    return state??null;
  }),
};
vi.mock('@/utils/cache',async original=>({...await original<typeof import('@/utils/cache')>(),getRedis:()=>redis,
  setTokenBucket:async(key:string,data:{token:string})=>{sessions.set(key,data);return true;},
  getTokenBucket:async(key:string)=>sessions.get(key),clearToken:async(key:string)=>sessions.delete(key)}));
const budget=vi.fn(async()=>({allowed:true,resetAt:Date.now()+60000}));
const phone='13800138000',account='fixture-operator',pwd='original-password';
const ip='192.0.2.5',base='https://test.invalid/adminapi/';
const login='mobile_login',reset='reset_pwd';
const password={new_pwd:'new-password-1234',conf_pwd:'new-password-1234'};
const binding=(purpose='both')=>JSON.stringify([[9,account,phone,purpose]]);
const env={
  APP_KEY:'fixture-admin-login-sms-secret-only',UPSTASH_REDIS_URL:'https://redis.invalid',UPSTASH_REDIS_TOKEN:'fixture',
  TOKEN_BUCKET:{getByName:()=>({consumeRateLimit:budget})},ALIYUN_SMS_ACCESS_KEY_ID:'fixture-access',
  ALIYUN_SMS_ACCESS_KEY_SECRET:'fixture-secret',ALIYUN_SMS_SIGN_NAME:'fixture-sign',ALIYUN_SMS_VERIFICATION_TEMPLATE_CODE:'SMS_12345',
} as unknown as Env & {ADMIN_PHONE_ACCESS:string;ADMIN_LOGIN_SMS:string;ADMIN_LOGIN_CAPTCHA:string};
const send=vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
  if(url!=='https://dysmsapi.aliyuncs.com/' || init?.method!=='POST') throw Error('Unexpected provider');
  return Response.json({Code:'OK',RequestId:'synthetic',BizId:'synthetic'});
});
let f:Awaited<ReturnType<typeof financeMemoryPostgres>>;
const app=new Hono<AppHonoEnv>();
app.onError(errorHandler);
app.use('*',async(c,next)=>{c.set('container',createContainerFromDb(f.db));await next();});
app.get('/session',adminAuthMiddleware(),c=>c.json({status:200,id:c.get('adminId')}));
app.route('/adminapi',adminapiRoutes);
const client={'user-agent':'fixture','CF-Connecting-IP':ip};
const actor=async()=>(await f.db.select().from(systemAdmin))[0];

beforeAll(async()=>{
  f=await financeMemoryPostgres([systemAdmin,smsRecord,systemLog]);
  expect(f.isMemory).toBe(true);
  vi.stubGlobal('fetch',send);
},30000);
beforeEach(async()=>{
  values.clear();sessions.clear();vi.clearAllMocks();
  env.ADMIN_PHONE_ACCESS=binding();
  env.ADMIN_LOGIN_CAPTCHA='imageCode';
  env.ADMIN_LOGIN_SMS='off';
  await f.reset();
  await f.db.insert(systemAdmin).values({id:9,account,phone,pwd:bcrypt.hashSync(pwd,4),level:0});
});
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});

async function post(path:string,body:unknown,headers:Record<string,string>={}) {
  const jobs:Promise<unknown>[]=[];
  const res=await app.request(base+path,{method:'POST',headers:{...client,'content-type':'application/json',...headers},
    body:typeof body==='string'?body:JSON.stringify(body)},env,{props:{},passThroughOnException(){},waitUntil(p){jobs.push(p);}});
  expect(res.headers.get('cache-control')).toContain('no-store');
  await Promise.all(jobs);
  const raw=await res.text();
  expect(raw).not.toMatch(/original-password|new-password|13800138000|fixture-secret|system_admin|admin-phone:|\\u0000/);
  return JSON.parse(raw);
}
async function proof(number=phone) {
  const clientUid=crypto.randomUUID();
  const res=await app.request(base+'captcha_pro?clientUid='+clientUid,{headers:client},env);
  const {data}=await res.json() as {data:{token:string}};
  const answer=await post('ajcheck',{clientUid,captchaType:'imageCode',token:data.token,code:'008251',account:number});
  expect(answer.status).toBe(200);
  return {'X-Login-Captcha':answer.data.captchaVerification as string};
}
async function begin(path=login,number=phone) {
  const accepted=await post(path,{step:'send',phone:number},await proof(number));
  expect(accepted).toMatchObject({status:200,data:{accepted:true,secure_key:expect.any(String),expires_in:300}});
  expect(Object.keys(accepted.data).sort()).toEqual(['accepted','expires_in','secure_key']);
  return accepted.data.secure_key as string;
}
async function challenge(path=login) {
  const secure_key=await begin(path);
  const fields=new URLSearchParams(String(send.mock.calls.at(-1)?.[1]?.body));
  expect(fields.get('PhoneNumbers')).toBe(phone);
  expect(fields.get('TemplateCode')).toBe('SMS_12345');
  expect(fields.get('Signature')).toBeTruthy();
  const {code}=JSON.parse(fields.get('TemplateParam')!);
  expect(code).toMatch(/^\d{6}$/);
  expect([...values.keys()].some(name=>name.startsWith('admin-phone:'))).toBe(true);
  expect(JSON.stringify([...values])).not.toMatch(/13800138000|fixture-operator|"code"|original-password/);
  return {step:'confirm',phone,secure_key,code:code as string,...(path===reset?password:{})};
}
async function session(token:string) {
  const response=await app.request('https://test.invalid/session',{headers:{authorization:'Bearer '+token}},env);
  return response.json() as Promise<{status:number}>;
}

it('requires a consumed image challenge and issues one admin session only on successful login',async()=>{
  expect((await post('is_captcha',{})).data).toEqual({is_captcha:true,captchaType:'imageCode',phone_access:['login','reset']});
  expect((await post(login,{phone,step:'send'})).status).not.toBe(200);
  const input=await challenge();
  expect(sessions.size).toBe(0);
  expect((await actor()).loginCount).toBe(0);
  const result=await post(login,input);
  expect(result).toMatchObject({status:200,data:{user_info:{id:9,account},menus:expect.any(Array),unique_auth:expect.any(Array)}});
  expect(await session(result.data.token)).toMatchObject({status:200,id:9});
  expect((await post(login,input)).status).not.toBe(200);
  expect(sessions.size).toBe(1);
  expect((await actor()).loginCount).toBe(1);
  expect(await f.db.select().from(systemLog)).toMatchObject([{adminId:9,action:'mobile_login'}]);
  expect(await f.db.select().from(smsRecord)).toMatchObject([{resultcode:100,content:'admin_phone_login (redacted)'}]);
});

it('resets only the password, invalidates existing JWTs and pending codes, and never signs in on reset',async()=>{
  const previous=await post(login,await challenge());
  expect((await session(previous.data.token)).status).toBe(200);
  await f.db.update(smsRecord).set({addTime:1});
  const unused=await challenge();
  await f.db.update(smsRecord).set({addTime:1});
  const input=await challenge(reset);
  const before=await actor();
  const result=await post(reset,input);
  expect(result).toMatchObject({status:200,data:{reset:true}});
  expect(Object.keys(result.data)).toEqual(['reset']);
  const after=await actor();
  expect(after).toEqual({...before,pwd:expect.any(String)});
  expect(bcrypt.getRounds(after.pwd)).toBe(12);
  expect(await bcrypt.compare(password.new_pwd,after.pwd)).toBe(true);
  expect((await session(previous.data.token)).status).not.toBe(200);
  expect((await post(login,unused)).status).not.toBe(200);
  expect((await post(reset,input)).status).not.toBe(200);
  expect(sessions.size).toBe(1);
  const logs=await f.db.select().from(systemLog);
  expect(logs.map(row=>row.action)).toEqual(['mobile_login','password_reset']);
  expect(JSON.stringify(logs)).not.toMatch(/13800138000|fixture-operator|password-1234|fixture-secret/);
});

it.each(['off','invalid','duplicate','passwordSms','noCaptcha','badPurpose'])('keeps phone actions off for %s',async kind=>{
  if(kind==='off') env.ADMIN_PHONE_ACCESS='';
  if(kind==='invalid') env.ADMIN_PHONE_ACCESS='{}';
  if(kind==='duplicate') env.ADMIN_PHONE_ACCESS=JSON.stringify([[9,account,phone,'both'],[10,'other',phone,'reset']]);
  if(kind==='passwordSms') env.ADMIN_LOGIN_SMS='required';
  if(kind==='noCaptcha') env.ADMIN_LOGIN_CAPTCHA='off';
  if(kind==='badPurpose') env.ADMIN_PHONE_ACCESS=binding('other');
  expect((await post('is_captcha',{})).data.phone_access).toBeUndefined();
  for(const path of [login,reset]) expect((await post(path,{phone,step:'send'})).status).not.toBe(200);
  expect(send).not.toHaveBeenCalled();
  expect(sessions.size).toBe(0);
});
it.each(['unknown','duplicate','wrongAccount','supplier','disabled','deleted','division','tenant'])(
  'does not disclose or send to an ineligible number for %s',async kind=>{
    if(kind==='duplicate') await f.db.insert(systemAdmin).values({id:10,account:'second',phone});
    if(kind==='wrongAccount') env.ADMIN_PHONE_ACCESS=JSON.stringify([[9,'other',phone,'both']]);
    if(kind==='supplier') await f.db.update(systemAdmin).set({adminType:4});
    if(kind==='disabled') await f.db.update(systemAdmin).set({status:0});
    if(kind==='deleted') await f.db.update(systemAdmin).set({isDel:1});
    if(kind==='division') await f.db.update(systemAdmin).set({divisionId:2});
    if(kind==='tenant') await f.db.update(systemAdmin).set({relationId:5});
    await begin(login,kind==='unknown'?'13900139000':phone);
    expect(send).not.toHaveBeenCalled();
    expect(await f.db.select().from(smsRecord)).toEqual([]);
    expect(values.size).toBe(0);
  });
it.each(['wrong','expired','ip','agent','changed','policy','resetAsLogin','loginAsReset','storage'])(
  'rejects reused or mismatched codes for %s',async kind=>{
    const isReset=kind==='resetAsLogin';
    const input=await challenge(isReset?reset:login);
    const {code,secure_key}=input;
    if(kind==='expired') for(const val of values.values()) val.expires=1;
    if(kind==='policy') env.ADMIN_LOGIN_SMS='required';
    if(kind==='changed') await f.db.update(systemAdmin).set({phone:'13900139000'});
    if(kind==='storage') redis.getdel.mockRejectedValueOnce(Error('offline'));
    const headers:Record<string,string>={};
    if(kind==='ip') headers['CF-Connecting-IP']='192.0.2.8';
    if(kind==='agent') headers['user-agent']='other';
    const data={step:'confirm',phone,secure_key,code:kind==='wrong'?code==='999999'?'000000':'999999':code};
    const result=kind==='loginAsReset'?await post(reset,{...data,...password}):await post(login,data,headers);
    expect(result.status).not.toBe(200);
    if(kind==='wrong') expect((await post(login,input)).status).not.toBe(200);
    expect(sessions.size).toBe(0);
    expect((await actor()).loginCount).toBe(0);
    expect(await f.db.select().from(systemLog)).toEqual([]);
  });
it('does not mix permissions, numbers, captcha proofs or accept duplicate or extra fields',async()=>{
  env.ADMIN_PHONE_ACCESS=binding('reset');
  const headers=await proof();
  expect((await post('is_captcha',{})).data.phone_access).toEqual(['reset']);
  expect((await post(login,{phone,step:'send'},headers)).status).not.toBe(200);
  for(const body of [{phone,step:'send',admin_id:9},'{"step":"send","step":"send","phone":"13800138000"}',
    {step:'send',phone:'13900139000'}]) expect((await post(reset,body,headers)).status).not.toBe(200);
  expect((await post(reset,{step:'send',phone},{...headers,'sec-fetch-site':'cross-site'})).status).not.toBe(200);
  expect((await post(reset,{step:'send',phone},{...headers,Origin:'https://other.test'})).status).not.toBe(200);
  expect((await post(reset,{step:'send',phone},{...headers,Referer:'https://other.test/'})).status).not.toBe(200);
  expect((await post(reset,{step:'send',phone},headers)).status).toBe(200);
  expect((await post(reset,{step:'send',phone},headers)).status).not.toBe(200);
  expect(send).toHaveBeenCalledTimes(1);
});
it('enforces source limits, delivery quotas and one attempt on provider rejection',async()=>{
  budget.mockResolvedValueOnce({allowed:false,resetAt:Date.now()+5000});
  expect((await post(login,{step:'send',phone})).status).not.toBe(200);
  send.mockRejectedValueOnce(Error('synthetic'));
  await begin();
  await begin(reset);
  expect(send).toHaveBeenCalledTimes(1);
  expect(await f.db.select().from(smsRecord)).toMatchObject([{resultcode:130}]);
  expect(values.size).toBe(0);
});
it('refuses short, mismatched, bcrypt-truncated and unchanged passwords',async()=>{
  const input=await challenge(reset);
  const old=await actor();
  expect((await post(reset,{...input,conf_pwd:'not-the-same'})).status).not.toBe(200);
  for(const next of ['too-short','茶'.repeat(25),' '.repeat(12),pwd]) {
    expect((await post(reset,{...input,new_pwd:next,conf_pwd:next})).status).not.toBe(200);
  }
  expect(await actor()).toEqual(old);
  expect(sessions.size).toBe(0);
});
it.each([login,reset])('rolls back %s if the audit record cannot commit',async path=>{
  const input=await challenge(path),old=await actor();
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT no_phone CHECK(type <> 'admin_phone')");
  try {
    expect((await post(path,input)).status).not.toBe(200);
    expect(await actor()).toEqual(old);
    expect((await post(path,input)).status).not.toBe(200);
    expect(sessions.size).toBe(0);
  } finally {await f.exec('ALTER TABLE system_log DROP CONSTRAINT no_phone');}
});

it('fails closed when the account changes while the provider accepts the message',async()=>{
  send.mockImplementationOnce(async()=>{
    await f.db.update(systemAdmin).set({phone:'13900139000'});
    return Response.json({Code:'OK',RequestId:'synthetic',BizId:'synthetic'});
  });
  await begin();
  expect(await f.db.select().from(smsRecord)).toMatchObject([{resultcode:100}]);
  expect(values.size).toBe(0);
  expect(sessions.size).toBe(0);
});

it('cannot use a second parallel confirmation after the first claim is consumed',async()=>{
  const answer=await challenge();
  const pair=await Promise.all([post(login,answer),post(login,answer)]);
  expect(pair.filter(response=>response.status===200)).toHaveLength(1);
  expect(await f.db.select().from(systemLog)).toHaveLength(1);
  expect((await actor()).loginCount).toBe(1);
  expect(sessions.size).toBe(1);
});
