import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemAttachment as image, systemConfig, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { MAX_MULTIPART_IMAGE_BYTES } from '@/services/system/AttachmentService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open:vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession:open,
}));
const path = '/adminapi/setting/config/upload', grant = 'config_image_upload.manage';
const basic = 'config.manage,attachment.manage', full = basic+','+grant;
const denied = [full+',user.view',full+',order.view',basic,basic+',7621',grant+',config.manage',
  grant+',attachment.manage',basic+',attachment_remote.manage'];
const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
const gif = Uint8Array.from(Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64'));
const info = vi.fn(async () => ({width:1,height:1}));
const output = vi.fn(async ({format}:{format:string})=>({
  response:()=>new Response(format === 'image/gif' ? gif : png,{headers:{'content-type':format}}),
}));
const clean = vi.fn(async (_key:string)=>{});
const put = vi.fn(async (_key:string,stream:ReadableStream,_options:unknown)=>({
  size:(await new Response(stream).arrayBuffer()).byteLength,
}));
const bucket = {put,delete:clean}, images = {info,input:()=>({output})};
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([image,systemLog,systemConfig],[full,...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:4}).where(eq(systemAdmin.id,8101));
  await f.db.update(systemAdmin).set({relationId:21}).where(eq(systemAdmin.id,8102));
  await f.db.insert(systemMenus).values({id:7621,type:1,access:1,authType:2,uniqueAuth:grant,apiUrl:path,methods:'POST'});
  await f.db.insert(systemConfig).values({menuName:'site_logo', value:'"/api/assets/17"'});
},30000);
beforeEach(async()=>{
  vi.clearAllMocks();
  Object.assign(f.env,{ASSETS_BUCKET:bucket,IMAGES:images});
  await f.db.delete(systemLog);
  await f.db.delete(image);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
});
afterEach(async()=>{
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
  expect(await f.db.select({value:systemConfig.value}).from(systemConfig)).toEqual([{value:'"/api/assets/17"'}]);
});
afterAll(async()=>{ vi.restoreAllMocks();await f?.close(); });

const file = (bytes:Uint8Array<ArrayBuffer>=png,type='image/png') => new File([bytes],'PRIVATE.png',{type});
function form(input:File = file(), key='file') {
  const body = new FormData();
  body.append(key,input);
  return body;
}
async function send(body:FormData = form(),role:string|null=full, headers:Record<string,string>={},url=path) {
  const req = new Request('https://fixture.invalid',{method:'POST',body});
  const bytes = new Uint8Array(await req.arrayBuffer());
  const response = await f.request(url,role,'POST',bytes,{
    'content-type':req.headers.get('content-type')!, 'content-length':String(bytes.length), ...headers,
  });
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const raw = await response.text();
  expect(raw).not.toMatch(/system_attachment|system_log|PRIVATE|attachments\/admin|SELECT |INSERT /);
  const result = JSON.parse(raw);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}
async function noWrites(){
  expect(await f.db.select().from(image)).toEqual([]);
  expect(await f.db.select().from(systemLog)).toEqual([]);
}

it('rejects numeric and partial privileges, other scopes and unauthenticated uploads before any media work',async()=>{
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  for(const role of [null,'customer',...denied]) expect((await send(form(),role)).status,String(role)).not.toBe(200);
  for(const key of ['x-store-id','x-supplier-id','x-tenant-id','x-merchant-id','x-http-method-override','content-encoding'])
    expect((await send(form(),full,{[key]:'1'})).status).toBe(400);
  expect((await send(form(),full,{},path+'?name=site_logo')).status).toBe(400);
  expect(info).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
  await noWrites();
});

it('requires one bounded multipart image and rejects alternate targets, duplicates and mismatched encodings',async()=>{
  for (const key of ['name','site_logo','file','filename','type','url','upload_type','pid','key','merchant_id']) {
    const data = form();
    data.append(key,key==='file'||key==='filename'?file():'1');
    expect((await send(data)).status,key).toBe(400);
  }
  const repeated = form();
  repeated.append('pid','0');repeated.append('pid','0');
  for (const data of [repeated,new FormData(),form(file(),'other'),form(file(png,'image/jpeg')),
    form(file(png,'image/svg+xml')),form(file(new Uint8Array(32))),form(file(new Uint8Array(0)))])
    expect((await send(data)).status).toBe(400);
  for (const length of ['0','1','invalid',String(MAX_MULTIPART_IMAGE_BYTES+1)])
    expect((await send(form(),full,{'content-length':length})).status).toBe(400);
  expect((await send(form(),full,{'content-type':'application/json'})).status).toBe(400);
  expect(info).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
  await noWrites();
});

it.each([['png',png,'file'],['gif',gif,'filename']] as const)('re-encodes %s into private platform media and leaves configuration untouched',async(extension,bytes,key)=>{
  const type = 'image/'+extension;
  const body = form(file(Uint8Array.from([...bytes,1,2]),type),key);
  body.append('pid','0');
  const response = await send(body);
  expect(response.status).toBe(200);
  const [row] = await f.db.select().from(image);
  expect(row).toMatchObject({type:1,relationId:0,moduleType:1,fileType:1,pid:0,imageType:8,
    realName:'config.'+extension,scanToken:'',attDir:'/api/assets/'+row.attId,sattDir:'/api/assets/'+row.attId});
  expect(response.data).toEqual({att_id:row.attId,name:row.realName,size:bytes.length,type,url:row.attDir,
    canonical_url:row.attDir,src:expect.stringContaining(row.attDir+'?expires=')});
  expect(response.data.src).toMatch(/&signature=[A-Za-z0-9_-]{43}$/);
  expect(put).toHaveBeenCalledOnce();
  expect(put.mock.calls[0][0]).toMatch(/^attachments\/admin\/1\//);
  expect(put.mock.calls[0][2]).toMatchObject({httpMetadata:{contentType:type,cacheControl:'private, no-store'}});
  expect(output).toHaveBeenCalledWith({format:type,quality:90,...(extension==='gif'?{anim:true}:{})});
  const logs = await f.db.select().from(systemLog);
  expect(logs).toMatchObject([{adminId:8100,type:'config_image_upload',path,method:'POST',action:'image:'+row.attId+':category:0'}]);
  expect(JSON.stringify(logs)).not.toMatch(/PRIVATE|signature|assets/);
  expect(clean).not.toHaveBeenCalled();
});

it('refuses missing bindings, invalid dimensions, failed decoding and revoked permission before put',async()=>{
  Object.assign(f.env,{IMAGES:undefined});
  expect((await send()).status).toBe(503);
  Object.assign(f.env,{IMAGES:images,ASSETS_BUCKET:undefined});
  expect((await send()).status).toBe(503);
  Object.assign(f.env,{ASSETS_BUCKET:bucket});
  info.mockResolvedValueOnce({width:5100,height:5000});
  expect((await send()).status).toBe(400);
  output.mockRejectedValueOnce(Error('PRIVATE'));
  expect((await send()).status).toBe(503);
  info.mockImplementationOnce(async()=>{
    await f.db.update(systemRole).set({rules:basic}).where(eq(systemRole.id,8100));
    return {width:1,height:1};
  });
  expect((await send()).status).toBe(400011);
  expect(put).not.toHaveBeenCalled();
  await noWrites();
});

it('cleans up a private object after role loss between R2 and the metadata transaction',async()=>{
  put.mockImplementationOnce(async(_key,stream)=>{
    await f.db.update(systemRole).set({rules:basic}).where(eq(systemRole.id,8100));
    return {size:(await new Response(stream).arrayBuffer()).byteLength};
  });
  expect((await send()).status).toBe(400011);
  expect(clean).toHaveBeenCalledWith(put.mock.calls[0][0]);
  await noWrites();
});

it.each(["RAISE EXCEPTION 'PRIVATE'",'UPDATE system_attachment SET relation_id=99',
  "UPDATE system_role SET rules='config.manage' WHERE id=8100"])('rolls back attachments and events after audit failure %s',async statement=>{
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${statement}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await send()).status).not.toBe(200);
    expect(put).toHaveBeenCalledOnce();
    expect(clean).toHaveBeenCalledWith(put.mock.calls[0][0]);
    await noWrites();
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});

it('drives the CommerceSettings picker through Axios and Hono without persisting signed previews or applying a stale upload',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const {parse,compileScript,compileTemplate} = require('@vue/compiler-sfc');
  const filename = resolve(admin,'src/pages/config/CommerceSettings.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'config-image'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'config-image',
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  const bundle = await build({absWorkingDir:admin,bundle:true,platform:'node',format:'cjs',
    alias:{'@':resolve(admin,'src')},write:false,external:['axios','vue','pinia','element-plus'],
    define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:admin,contents:script.content+"\nexport { default as http } from '@/utils/request';"}});
  const { createRenderer, nextTick } = require('vue');
  const { createPinia } = require('pinia');
  let token = 'fixture-session';
  const local = {userInfo:{id:8100,level:1,division_id:0},menus:[],uniqueAuth:full.split(',')};
  vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='admin_token'?token:JSON.stringify(local)});
  const error = vi.fn();
  const loader = (specifier:string) => specifier==='element-plus'
    ? {ElMessage:{error,success:vi.fn(),warning:vi.fn()}} : require(specifier);
  const module = {exports:{}};
  new Function('require','module','exports',bundle.outputFiles[0].text)(loader,module,module.exports);
  const {default:component,http} = module.exports as {
    default:{setup(props:object,context:object):any};
    http:{getUri(config:unknown):string; defaults:{adapter?:(config:any)=>Promise<unknown>}};
  };
  const renderer = createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
  let view:ReturnType<typeof component.setup>;
  const app = renderer.createApp({setup(){view=component.setup({},{expose(){}});return ()=>null;}});
  app.use(createPinia());
  const calls:string[] = [];
  let corrupt = false, hold = false;
  const deferred:{release?:()=>void} = {};
  http.defaults.adapter = async config=>{
    const url = http.getUri(config);
    calls.push(url);
    const result = (data:unknown)=>({config,status:200,headers:{},data});
    if(url==='/adminapi/config/commerce' && config.method==='get')
      return result({status:200,data:{basic:{site_logo:'',admin_login_slide:[]},division:{division_open:0},asset_previews:{}}});
    if(url.startsWith('/adminapi/file/file?'))return result({status:200,data:{list:[],count:0}});
    expect(url).toBe(path);
    expect(config.headers['Authori-zation']).toBe('Bearer fixture-session');
    expect(config.method).toBe('post');
    expect([...config.data.keys()]).toEqual(['file']);
    const data = await send(config.data);
    if(corrupt)data.data.canonical_url='https://other.invalid/asset';
    if(hold)await new Promise<void>(resolve=>{deferred.release=resolve;});
    return result(data);
  };
  try {
    app.mount({});
    await vi.waitFor(()=>expect(view.loading.value).toBe(false));
    expect(view.canUploadConfig.value).toBe(true);
    view.openAssetPicker('site_logo');
    await view.uploadAsset({file:file()});
    await nextTick();
    expect(error).not.toHaveBeenCalled();
    const reference = view.form.value.basic.site_logo;
    expect(reference).toMatch(/^\/api\/assets\/[1-9]\d*$/);
    expect(view.assetPreview(reference)).toContain(reference+'?expires=');
    expect(view.assetDialog.value).toBe(false);
    view.openAssetPicker('admin_login_slide');
    await view.uploadAsset({file:file()});
    expect(view.form.value.basic.admin_login_slide).toEqual([expect.stringMatching(/^\/api\/assets\/[1-9]\d*$/)]);
    expect(JSON.stringify(view.form.value.basic)).not.toContain('signature');
    corrupt=true;
    await view.uploadAsset({file:file()});
    expect(error).toHaveBeenCalledWith(expect.stringContaining('回执'));
    expect(view.form.value.basic.admin_login_slide).toHaveLength(1);
    corrupt=false;
    hold=true;
    const pending=view.uploadAsset({file:file()});
    const release=await vi.waitFor(()=>{
      if(!deferred.release)throw Error('Waiting for upload');
      return deferred.release;
    });
    token='replacement-session';
    release();
    await pending;
    expect(view.form.value.basic.admin_login_slide).toHaveLength(1);
    expect(view.assetUploading.value).toBe(false);
    expect(calls.filter(url=>url===path)).toHaveLength(4);
    expect(calls.filter(url=>url==='/adminapi/config/commerce')).toHaveLength(1);
    expect(calls).not.toContain('/adminapi/file/upload');
  } finally {app.unmount();vi.unstubAllGlobals();}
});
