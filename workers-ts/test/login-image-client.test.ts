import { loginCodeImage } from '@/services/auth/LoginCodeImage';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

type Surface = 'admin'|'supplier';
type Ref<T> = {value:T};
type View = {
  ready: Ref<boolean>; code: Ref<string>; puzzle: Ref<{token:string;captchaType:string}|undefined>;
  form: {account:string;pwd?:string;password?:string}; formRef?:Ref<{validate():Promise<boolean>}>;
  smsCode:Ref<string>; finishSms():Promise<void>;
  submit():Promise<void>; handleLogin():Promise<void>; refresh():Promise<void>;
};

// Mount each SFC setup and its own API module. Only transport, navigation,
// form validation and password submission are substituted.
async function mount(surface:Surface, sms=false) {
  const root=resolve(import.meta.dirname,'../../view/'+surface+'-ts');
  const local=createRequire(resolve(root,'package.json'));
  const {parse,compileScript}=local('@vue/compiler-sfc');
  const vue=local('vue');
  const entry=resolve(root,'src/pages/Login.vue');
  const script=compileScript(parse(readFileSync(entry,'utf8'),{filename:entry}).descriptor,{id:'login-image'});
  const bundle=await build({stdin:{contents:script.content,loader:'ts',resolveDir:resolve(root,'src/pages')},
    platform:'node',format:'cjs',write:false,bundle:true,
    plugins:[{name:'client',setup(builder){
      builder.onResolve({filter:/^@\/api\/loginSms$/},()=>({path:resolve(root,'src/api/loginSms.ts')}));
      builder.onResolve({filter:/^@\/api\/loginCaptcha$/},()=>({path:resolve(root,'src/api/loginCaptcha.ts')}));
    }}],external:['vue','vue-router','@/api/publicBranding','@/utils/request','./http','@/stores/auth','element-plus','@element-plus/icons-vue']});
  const calls:{path:string;data:Record<string,string>}[]=[];
  const login=vi.fn(), go=vi.fn(), errors=vi.fn();
  const png=await loginCodeImage('003801');
  let malformed=false;
  async function send(path:string,data:Record<string,string>){
    calls.push({path,data});
    if(path==='/is_captcha')return {is_captcha:true,captchaType:'imageCode',system_secure_type:sms?1:undefined};
    if(sms && path==='/login/secure')return {phone:'138****8000',secure_key:'00000000-0000-4000-8000-000000000003'};
    if(sms && path==='/verify')return {sent:true,expires_in:300};
    if(sms && path==='/login')return {token:'fixture'};
    if(path==='/captcha_pro'||path==='/captcha_store')return {
      token:crypto.randomUUID(),originalImageBase64:malformed?png.slice(0,104):png,expires_in:120,captchaType:'imageCode'};
    if(path==='/ajcheck'){
      if(data.code!=='003801')throw Error('invalid answer');
      return {captchaVerification:data.clientUid+'.00000000-0000-4000-8000-000000000001'};
    }
    throw Error('Unexpected '+path);
  }
  const dependencies:Record<string,unknown>={
    vue,'vue-router':{useRoute:()=>({query:{}}),useRouter:()=>({push:go,replace:go})},
    '@/stores/auth':{useAuthStore:()=>({login,signIn:login,acceptLogin:login})},
    '@/api/publicBranding':{apiPublicBranding:async()=>({admin_login_slide:[]}),applyFavicon:vi.fn()},
    '@/utils/request':{get:(path:string,options:{params:Record<string,string>})=>send(path,options.params),post:send,getData:(v:unknown)=>v},
    './http':{apiRequest:(options:{url:string;params:Record<string,string>;data:Record<string,string>})=>send(options.url,options.params??options.data)},
    'element-plus':{ElMessage:{success:vi.fn(),error:errors}},'@element-plus/icons-vue':{},
  };
  const mod={exports:{} as {default:{setup(props:unknown,context:unknown):View}}};
  new Function('module','require',bundle.outputFiles[0].text)(mod,(name:string)=>{
    if(!Object.hasOwn(dependencies,name))throw Error('Unexpected dependency '+name);
    return dependencies[name];
  });
  let view!:View;
  const renderer=vue.createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
  const app=renderer.createApp({setup(props:unknown,context:unknown){view=mod.exports.default.setup(props,context);return ()=>null;}});
  app.mount({});
  await vi.waitFor(()=>expect(view.ready.value).toBe(true));
  if(view.formRef)view.formRef.value={validate:async()=>true};
  Object.assign(view.form,{account:'operator',pwd:'password-only',password:'password-only'});
  return {view,calls,login,go,errors,malform:()=>{malformed=true;},close:()=>app.unmount(),
    submit:()=>surface==='admin'?view.handleLogin():view.submit()};
}

it.each(['admin','supplier'] as const)('refreshes a failed image, discards stale digits and sends only the new proof from the %s page',async surface=>{
  const client=await mount(surface);
  const {view,calls,login,errors,go,submit}=client;
  try {
    const image=surface==='admin'?'/captcha_pro':'/captcha_store';
    expect(calls.map(c=>c.path)).toEqual(['/is_captcha',image]);
    const first=view.puzzle.value!;
    expect(first.captchaType).toBe('imageCode');
    view.code.value='112233';
    await submit();
    expect(errors).toHaveBeenCalledOnce();
    expect(login).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(view.code.value).toBe('');
    const next=view.puzzle.value!;
    expect(next.token).not.toBe(first.token);
    view.code.value='003801';
    await Promise.all([submit(),submit()]);
    expect(calls.map(c=>c.path)).toEqual(['/is_captcha',image,'/ajcheck','/is_captcha',image,'/ajcheck']);
    const uid=calls[4].data.clientUid;
    expect(uid).not.toBe(calls[1].data.clientUid);
    expect(calls[5].data).toEqual({account:'operator',clientUid:uid,token:next.token,code:'003801',captchaType:'imageCode'});
    expect(JSON.stringify(calls)).not.toContain('password-only');
    expect(login).toHaveBeenCalledExactlyOnceWith('operator','password-only',uid+'.00000000-0000-4000-8000-000000000001');
    expect(go).toHaveBeenCalledExactlyOnceWith('/dashboard');
  } finally {client.close();}
});

it.each(['admin','supplier'] as const)('keeps the %s password form disabled on a malformed image',async surface=>{
  const client=await mount(surface);
  try{
    client.malform();
    await client.view.refresh();
    expect(client.view.ready.value).toBe(false);
    expect(client.view.puzzle.value).toBeUndefined();
    await client.submit();
    expect(client.login).not.toHaveBeenCalled();
    expect(client.calls.some(call=>call.path==='/ajcheck')).toBe(false);
  }finally{client.close();}
});

it('clears the password before the SMS step and commits the session only after verification', async()=>{
  const {view,calls,login,go,submit,close}=await mount('admin', true);
  try {
    view.code.value='003801';
    await submit();
    const key={account:'operator',secure_key:'00000000-0000-4000-8000-000000000003'};
    expect(calls.map(c=>c.path)).toEqual(['/is_captcha','/captcha_pro','/ajcheck','/login/secure','/verify']);
    expect(calls[3].data).toEqual({account:'operator',pwd:'password-only'});
    expect(calls[4].data).toEqual(key);
    expect(view.form.pwd).toBe('');
    expect(login).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    view.smsCode.value='001234';
    await view.finishSms();
    expect(calls[5]).toEqual({path:'/login',data:{...key,code:'001234'}});
    expect(login).toHaveBeenCalledWith({token:'fixture'});
    expect(go).toHaveBeenCalledWith('/dashboard');
  } finally { close(); }
});
