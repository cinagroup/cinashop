import type { Context } from 'hono';
import type { AppVariables,Env } from '@/env';
import { assertAdminConfirmation,assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { erpId,erpInteger } from '@/services/erp/ErpInput';
import { parseErpStyles } from '@/services/erp/ErpProductCatalog';
import { importErpProducts } from '@/services/erp/ErpProductImport';
import { BadRequestException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type Admin=Context<{Bindings:Env;Variables:AppVariables}>;
function styles(sheet:unknown) {
  if(typeof sheet!=='string' || /[\t,\p{Cf}]/u.test(sheet.replace(/^\uFEFF/u,'')))
    throw new BadRequestException('请上传 UTF-8 单列款式表');
  const [header,...values]=sheet.replace(/^\uFEFF/u,'').split(/\r?\n/u);
  if(!/^(?:spu|款式编码)$/iu.test(header.trim()))throw new BadRequestException('首行须为 SPU 或款式编码');
  return parseErpStyles(values);
}
export async function importSheet(c:Admin){
  return run(c,await legacyWriteBody(c.req.raw,65536),'sheet');
}
export async function syncStyles(c:Admin,query:Map<string,string>){
  return run(c,Object.fromEntries(query),'sync');
}
async function run(c:Admin,body:Record<string,unknown>,source:'sheet'|'sync'){
  const request=c.req.raw, headers=request.headers;
  if(Object.keys(body).some(k=>!['request_id','connection','cate_id','cover_id',source==='sheet'?'sheet':'spu_str'].includes(k)) ||
      ['x-http-method-override','x-method-override','x-http-method','if-none-match','range'].some(h=>headers.has(h)))
    throw new BadRequestException('ERP 导入参数无效');
  const request_id=erpId(body.request_id),tag=headers.get('If-Match');
  if(headers.get('Idempotency-Key')!==request_id || (tag!==null && !/^"[a-f0-9]{64}"$/u.test(tag)))
    throw new BadRequestException('ERP 导入请求标识或预览版本无效');
  const revision=tag===null?null:tag.slice(1,-1);
  const target=['erp-product-import',revision??'preview',request_id].join(':');
  if(source==='sync')assertConfirmedGet(request,'X-Admin-Confirmed',url=>{
    if(url.pathname!=='/erpapi/product/syncProduct')throw new BadRequestException('ERP 导入路径无效');
    return target;
  });
  else assertAdminConfirmation(request,'X-Admin-Confirmed',target);
  const input={source,request_id,connection:erpId(body.connection),cate_id:erpInteger(body.cate_id,'平台分类'),
    cover_id:erpInteger(body.cover_id,'平台图片'),styles:source==='sheet'?styles(body.sheet):
      parseErpStyles(typeof body.spu_str==='string'?body.spu_str.split(','):[])};
  const result=await importErpProducts(c.get('container'),c.env,{id:c.get('adminId')??0,
    authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0},input,revision);
  return jsonOk(c,result);
}
