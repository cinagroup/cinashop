import request, { getData } from '@/utils/request';
import { getAdminSession,getToken } from '@/utils/auth';

type Item={style:string;name:string;unit:string;variants:{code:string;option:string;price:string;cost:string;market:string;barcode:string}[]};
type Preview={preview:true;list:Item[];revision:string;request_id:string};
type Result={preview:false;product_ids:number[];request_id:string;replayed:boolean};
export async function previewErpProducts(input:{connection:string;sheet:string;cover_id:number;cate_id:number},signal:AbortSignal){
  const token=getToken(),session=localStorage.getItem('admin_session'),key=crypto.randomUUID();
  const body=JSON.stringify({...input,request_id:key});
  function invalid(){return Error('登录、导入条件或回执已变化，请重新核对');}
  function check(){
    const current=getAdminSession();
    if(signal.aborted || !token || getToken()!==token || localStorage.getItem('admin_session')!==session ||
        current?.userInfo.division_id!==0 || (current.userInfo.level!==0 &&
          !['product.view','product.manage','product_erp_import.manage','erp.connection.manage','attachment.view']
            .every(k=>current.uniqueAuth.includes(k))))throw invalid();
  }
  async function send(revision?:string){
    check();
    const data=await getData<Preview|Result>(request.post('/product/import_erp_product',body,{
      signal,headers:{'Content-Type':'application/json','Idempotency-Key':key,
        'X-Admin-Confirmed':['erp-product-import',revision??'preview',key].join(':'),
        ...(revision?{'If-Match':'"'+revision+'"'}:{})},
      transformRequest:[(_:unknown,h:Record<string,unknown>)=>{
        check();
        if(h['Authori-zation']!=='Bearer '+token)throw invalid();
        return body;
      }],
    }));
    check();
    if(!data || data.request_id!==key)throw invalid();
    return data;
  }
  const preview=await send();
  const selected=[...new Set(input.sheet.split(/\r?\n/u).slice(1).map(x=>x.trim()).filter(Boolean))];
  if(preview.preview!==true || !/^[a-f0-9]{64}$/u.test(preview.revision) || !Array.isArray(preview.list) ||
     !selected.length || selected.length>10 || selected.length!==preview.list.length ||
     preview.list.some((item,i)=>item.style!==selected[i] || !Array.isArray(item.variants) || !item.variants.length ||
       item.variants.length>50 || item.variants.some(v=>!v.code || ![v.price,v.cost,v.market].every(n=>/^\d+\.\d{2}$/u.test(n)))))throw invalid();
  const confirmation=selected.join(',');
  return {list:preview.list,confirmation,async confirm(typed:string){
    if(typed!==confirmation)throw invalid();
    const saved=await send(preview.revision);
    if(saved.preview!==false || typeof saved.replayed!=='boolean' || !Array.isArray(saved.product_ids) ||
       saved.product_ids.length!==selected.length || new Set(saved.product_ids).size!==selected.length ||
       saved.product_ids.some(id=>!Number.isSafeInteger(id) || id<1 || id>2147483647))throw invalid();
    return saved.product_ids;
  }};
}
