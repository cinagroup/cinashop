import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('previews, sends ordered steps once, and only checks the original receipt after interruptions', async () => {
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/pages/content/WechatContent.vue'),'utf8');
  expect(page).toContain('<WechatNewsPush v-if="activeTab === \'news\'" />');
  const filename = resolve(admin,'src/components/WechatNewsPush.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'wechat-push'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'wechat-push',
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  const bundle = await build({absWorkingDir:admin,bundle:true,platform:'node',format:'cjs',
    alias:{'@':resolve(admin,'src')},write:false,external:['axios','vue','pinia','vue-router'],
    define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:admin,contents:script.content+
      "\nexport {default as http} from '@/utils/request'; export {useAuthStore} from '@/stores/auth';"}});
  const module = {exports:{}};
  let token = 'synthetic-session';
  vi.stubGlobal('localStorage',{getItem:(name:string)=>name==='admin_token'?token:null});
  try {
    new Function('require','module','exports',bundle.outputFiles[0].text)(require,module,module.exports);
    const {default:component,http,useAuthStore} = module.exports as {
      default:{setup(props:object,context:object):{preview():Promise<void>;submit():Promise<void>;check():Promise<void>;select(check:boolean):void;
        message:{value:string};group:{value:string};members:{value:string};review:{value:unknown};
        id:{value:string};confirmed:{value:boolean};busy:{value:boolean};checking:{value:boolean};allowed:{value:boolean}}};
      http:{getUri(config:unknown):string;defaults:{adapter?:(config:any)=>Promise<unknown>}};
      useAuthStore:()=>{token:string;uniqueAuth:string[];userInfo:{id:number;level:number}};
    };
    const {createRenderer} = require('vue');
    const renderer = createRenderer({
      createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null,
    });
    const pinia = require('pinia').createPinia();
    let panel!:ReturnType<typeof component.setup>;
    const app = renderer.createApp({setup(){
      panel=component.setup({},{expose(){},});
      return ()=>null;
    }});
    const route = require('vue').reactive({fullPath:'/notifications'});
    app.provide(require('vue-router').routeLocationKey,route);
    app.use(pinia);
    const auth = useAuthStore();
    auth.userInfo={id:4,level:1};
    auth.uniqueAuth=['wechat_content.manage','user.manage'];
    const calls:{url:string;body:unknown;id:string;action:string;signal:AbortSignal}[]=[];
    let state='ok', release:(()=>void)|undefined;
    const plan='1999999999.'+'e'.repeat(64);
    http.defaults.adapter=async config=>{
      const id=config.headers['Idempotency-Key'],action=config.headers['X-Admin-Confirmed'];
      const body=JSON.parse(config.data);
      calls.push({url:http.getUri(config),body,id,action,signal:config.signal});
      if(state==='hold') await new Promise<void>(done=>{release=done;});
      const data=action==='wechat-push-preview' ? {plan,recipients:2,
        article:{id:11,title:'title',description:'',image:'cover',url:'detail'}} :
        action==='wechat-push-check' ? {total:2,state:'unknown',accepted:1} :
        {total:2,state:'accepted',accepted:state==='wrong'?2:body.index+1};
      return {config,status:200,data:{status:200,msg:'ok',data:{request_id:id,...data}}};
    };
    app.mount({});
    try {
      expect(panel.allowed.value).toBe(false);
      auth.uniqueAuth.push('wechat_push.manage');
      expect(panel.allowed.value).toBe(true);
      panel.group.value='21';
      panel.members.value='1,1';
      await panel.preview();
      expect(calls).toHaveLength(0);
      panel.members.value='2,1';
      await Promise.all([panel.preview(),panel.preview()]);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({url:'/adminapi/app/wechat/push',body:{id:'21',user_ids:'2,1'},action:'wechat-push-preview'});
      await panel.submit();
      expect(calls).toHaveLength(1);
      panel.confirmed.value=true;
      panel.members.value='1,2';
      expect(panel.review.value).toBeUndefined();
      expect(panel.confirmed.value).toBe(false);
      await panel.preview();
      panel.confirmed.value=true;
      await Promise.all([panel.submit(),panel.submit()]);
      expect(calls).toHaveLength(4);
      for (const index of [0,1]) expect(calls[2+index]).toMatchObject({
        id:calls[1].id,body:{id:'21',user_ids:'1,2',index,plan},action:'wechat-push-send'});
      expect(panel.message.value).toContain('2 / 2');
      panel.select(false);
      panel.group.value='21';
      panel.members.value='2,1';
      await panel.preview();
      panel.confirmed.value=true;
      state='wrong';
      await panel.submit();
      await panel.submit();
      expect(calls).toHaveLength(6);
      expect(panel.message.value).toContain('勿重复发送');
      await panel.check();
      expect(calls[6]).toMatchObject({id:calls[4].id,body:{},action:'wechat-push-check'});
      expect(panel.message.value).toContain('结果不明');
      state='hold';
      const check=panel.check();
      await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
      auth.token=token='changed-session';
      expect(calls[7].signal.aborted).toBe(true);
      release!();
      await check;
      expect(panel.id.value).toBe('');
      expect(panel.busy.value).toBe(false);
      expect(panel.message.value).toBe('');
    } finally {app.unmount();}
  } finally {vi.unstubAllGlobals();}
});
