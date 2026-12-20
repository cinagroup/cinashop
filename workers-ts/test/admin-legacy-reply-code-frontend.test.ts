import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('does not provision on open, gates submission, rechecks ready images and forgets a stale request', async () => {
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin,'src/pages/content/WechatContent.vue');
  const { descriptor,errors } = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'reply-code'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'reply-code',
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  expect(descriptor.template.content).toContain('@click="loadReplyCode(true)"');
  const bundle = await build({absWorkingDir:admin,bundle:true,platform:'node',format:'cjs',
    write:false,external:['@/*','vue','element-plus'],define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:admin,contents:script.content}});
  const vue = require('vue');
  const auth = vue.reactive({token:'one',userInfo:{level:1},uniqueAuth:['wechat_content.view']});
  const pending = {status:'pending',url:''};
  const ready = {status:'ready',url:'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=owned'};
  const read = vi.fn(async (_id:number,_signal:AbortSignal) => pending);
  const provision = vi.fn(async () => ({status:'ready',url:'https://unverified.example'}));
  let cleanup!:()=>void;
  const modules: Record<string,unknown> = {
    vue:{...vue,onMounted:()=>{},onBeforeUnmount:(fn:()=>void)=>{cleanup=fn;}},
    'element-plus':{ElMessage:{error:vi.fn(),info:vi.fn()}},
    '@/stores/auth':{useAuthStore:()=>auth},'@/utils/auth':{getToken:()=>auth.token},
    '@/api/replyCode':{downloadReplyCode:read},'@/api/wechatContent':{apiWechatReplyCodeProvision:provision},
  };
  const module = {exports:{} as {default:{setup(props:object,context:object):{
    openReplyCode(row:object):void;loadReplyCode(generate:boolean):Promise<void>;
    replyCode:{url:string};replyCodeDialog:{value:boolean};replyCodeLoading:{value:boolean};
  }}}};
  new Function('require','module','exports',bundle.outputFiles[0].text)((name:string) => modules[name],module,module.exports);
  const scope = vue.effectScope();
  const panel = scope.run(() => module.exports.default.setup({},{expose(){}})) as ReturnType<typeof module.exports.default.setup>;
  try {
    const row = {id:12,key:'example',status:1};
    panel.openReplyCode({...row,status:0});
    expect(read).not.toHaveBeenCalled();
    panel.openReplyCode(row);
    await vi.waitFor(() => expect(panel.replyCodeLoading.value).toBe(false));
    await panel.loadReplyCode(true);
    expect(provision).not.toHaveBeenCalled();
    auth.uniqueAuth.push('wechat_content.manage');
    expect(panel.replyCodeDialog.value).toBe(false);
    panel.openReplyCode(row);
    await vi.waitFor(() => expect(panel.replyCodeLoading.value).toBe(false));
    expect(provision).not.toHaveBeenCalled();
    read.mockResolvedValueOnce(ready);
    await panel.loadReplyCode(true);
    expect(provision).toHaveBeenCalledExactlyOnceWith(row.id);
    expect(panel.replyCode.url).toBe(ready.url);
    let release!:()=>void;
    read.mockImplementationOnce(() => new Promise(resolve => {release=()=>resolve(ready);}));
    const refresh = panel.loadReplyCode(false);
    const signal = read.mock.calls.at(-1)![1];
    auth.token = 'two';
    expect(signal.aborted).toBe(true);
    release(); await refresh;
    expect(panel.replyCode.url).toBe('');
    expect(panel.replyCodeDialog.value).toBe(false);
  } finally { cleanup(); scope.stop(); }
});
