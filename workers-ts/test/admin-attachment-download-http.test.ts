import { build } from 'esbuild';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAttachment, systemMenus } from '@/models/schema';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {session} = vi.hoisted(() => ({session:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const permission = 'attachment_download.view', view = 'attachment.view', role = view+','+permission;
const division = role+',order.view', numeric = view+',451', path = '/adminapi/download';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const key = 'attachments/admin/1/2026/11/77c8183c-1951-4c80-a493-1cfa0046a280.png';
const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
const object = () => ({
  key, size:png.byteLength, httpMetadata:{contentType:'image/png'},customMetadata:{ownerType:'1',ownerId:'0'},
  body:new Response(png).body!, arrayBuffer: async()=>png.slice().buffer,
});
const get = vi.fn(async (_key:string)=>object());

beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No network'));
  f=await adminLegacyHttp([systemAttachment],[role,division,numeric,permission,view,'attachment.manage']);
  f.env.ASSETS_BUCKET={get} as unknown as R2Bucket;
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:451,apiUrl:'download',methods:'GET',authType:2,access:1,uniqueAuth:permission});
  await f.exec('update system_admin set division_id=4 where id=8101');
},30000);
beforeEach(async()=>{
  get.mockClear();
  await f.exec('truncate system_attachment');
  await f.db.insert(systemAttachment).values({attId:7,type:1,moduleType:1,fileType:1,relationId:0,name:key,
    imageType:8,attDir:'/api/assets/7',sattDir:'/api/assets/7',attType:'image/png',attSize:String(png.length),realName:'PRIVATE.html'});
});
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
const read = (account:string|null=role,query='?att_id=7',headers?:Record<string,string>) =>
  f.request(path+query,account,'GET',undefined,headers);
async function failure(response: Response, status: number) {
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(response.headers.has('content-disposition')).toBe(false);
  const raw=await response.text();
  expect(raw).not.toMatch(/PRIVATE|attachments\/|system_attachment|synthetic-|iVBOR/u);
  expect(JSON.parse(raw)).toMatchObject({status,data:null});
}
it('binds the response to the original platform image and never uses a submitted file name',async()=>{
  const before=await f.db.select().from(systemAttachment);
  const result=await read();
  expect(result.headers.get('content-disposition')).toBe('attachment; filename="image-7.png"');
  expect(result.headers.get('content-type')).toBe('application/octet-stream');
  expect(result.headers.get('x-content-type-options')).toBe('nosniff');
  expect(result.headers.get('cache-control')).toContain('no-store');
  expect(new Uint8Array(await result.arrayBuffer())).toEqual(png);
  expect(get).toHaveBeenCalledExactlyOnceWith(key);
  expect(await f.db.select().from(systemAttachment)).toEqual(before);
});
it('requires both platform grants before any object access',async()=>{
  await failure(await read(null),ApiErrorCode.ERR_LOGIN);
  for(const account of [view,permission,division,numeric,'attachment.manage'])
    await failure(await read(account),ApiErrorCode.ERR_AUTH);
  expect(get).not.toHaveBeenCalled();
});
it('rejects paths, extra arguments, overrides and ranges',async()=>{
  for(const query of ['', '?att_id=07','?att_id=0','?att_id=2147483648','?att_id=7&att_id=7',
    '?att_id=7&url=https://other.invalid','?file=abc','?att_id=7&path=logo.png'])
    await failure(await read(role,query),400);
  for(const name of ['range','x-supplier-id','x-admin-id','x-http-method-override'])
    await failure(await read(role,undefined,{[name]:'1'}),400);
  expect(get).not.toHaveBeenCalled();
});
it.each(['type=4','relation_id=8','module_type=2','file_type=2','image_type=1',"att_dir='/api/assets/8'",
  "name='attachments/user/1/image.png'","att_size='10485761'","att_type='image/jpeg'"])
  ('rejects mismatched or out-of-scope metadata before reading R2 when %s',async change=>{
    await f.exec('update system_attachment set '+change);
    await failure(await read(),404);
    expect(get).not.toHaveBeenCalled();
  });
it('withholds bytes when membership or metadata changes during a read',async()=>{
  get.mockImplementationOnce(async()=>{
    await f.exec("update system_role set rules='attachment.view' where id=8100");
    return object();
  });
  try { await failure(await read(),ApiErrorCode.ERR_AUTH); }
  finally { await f.exec("update system_role set rules='attachment.view,attachment_download.view' where id=8100"); }
  get.mockImplementationOnce(async()=>{await f.exec('delete from system_attachment');return object();});
  await failure(await read(),404);
});
it('withholds invalid object bodies and sanitizes bucket failures',async()=>{
  for(const overrides of [{size:0},{key:'PRIVATE'},{customMetadata:{ownerId:'6',ownerType:'4'}},
    {arrayBuffer:async()=>new ArrayBuffer(png.length)},{arrayBuffer:async()=>png.slice(0,10).buffer}]){
    get.mockResolvedValueOnce({...object(),...overrides});
    await failure(await read(),404);
  }
  get.mockRejectedValueOnce(Error('PRIVATE'));
  await failure(await read(),503);
});

it('delivers the HTTP bytes through the real Admin request adapter and drops stale or mismatched downloads',async()=>{
  const root=resolve(import.meta.dirname,'../../view/admin-ts');
  const built=await build({absWorkingDir:root,stdin:{resolveDir:root,contents:`
    export {default as request} from './src/utils/request';
    export * from './src/api/attachmentDownload';
  `},alias:{'@':resolve(root,'src')},bundle:true,platform:'browser',format:'cjs',write:false});
  const module={exports:{} as any};
  let token='first';
  const stored=JSON.stringify({userInfo:{id:8100,division_id:0,level:1},menus:[],uniqueAuth:role.split(',')});
  const link={href:'',download:'',click:vi.fn()};
  vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='admin_token'?token:stored});
  vi.stubGlobal('document',{createElement:()=>link});
  try {
    new Function('module','exports',built.outputFiles[0].text)(module,module.exports);
    const {request,downloadImage}=module.exports;
    let change=false;
    request.defaults.adapter=async(config:any)=>{
      expect(config.url).toBe('/download');
      expect(config.params).toEqual({att_id:7});
      expect(config.headers['Authori-zation']).toBe('Bearer first');
      const response=await read();
      if(change)token='second';
      return {config,headers:Object.fromEntries(response.headers),status:response.status,data:await response.arrayBuffer()};
    };
    const item={att_id:7,canonical_url:'/api/assets/7',att_type:'image/png',type:1,module_type:1,
      file_type:1,relation_id:0,raw_size:png.length};
    const signal=new AbortController().signal;
    await downloadImage(item,signal);
    expect(link.download).toBe('image-7.png');
    expect(link.href.startsWith('blob:')).toBe(true);
    await expect(downloadImage({...item,att_type:'image/jpeg'},signal)).rejects.toThrow('下载文件不匹配');
    await expect(downloadImage({...item,raw_size:1},signal)).rejects.toThrow('下载文件大小不匹配');
    await expect(downloadImage({...item,relation_id:3},signal)).rejects.toThrow('请选择平台素材中心原图');
    change=true;
    await expect(downloadImage(item,signal)).rejects.toThrow('下载权限已变更');
    expect(link.click).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledTimes(4);
  } finally { vi.unstubAllGlobals(); }
});
