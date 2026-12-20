import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

type Item = {id:number;store_name:string;spu:string;sku_count:number};
type Preview = {preview:true;list:Item[];request_id:string;revision:string|null};
type Result = {preview:false;ids:number[];request_id:string;deleted:true;replayed:boolean};

export async function reviewRecycleBin(signal:AbortSignal) {
  const token=getToken(), session=localStorage.getItem('admin_session'), key=crypto.randomUUID();
  const invalid=()=>Error('登录或回收站已变化');
  function check() {
    const current=getAdminSession();
    if (signal.aborted || !token || getToken()!==token || localStorage.getItem('admin_session')!==session ||
        current?.userInfo.division_id!==0 || (current.userInfo.level!==0 &&
          !['product.view','product.manage','product_purge.manage','product_recycle_clear.manage']
            .every(k=>current.uniqueAuth.includes(k)))) throw invalid();
  }
  async function send(revision?:string) {
    check();
    const data=await getData<Preview|Result>(request.get('/system/clear/recycle',{
      signal, headers:{'Cache-Control':'no-store','Idempotency-Key':key,
        'X-Admin-Confirmed':['clear-recycle',revision??'preview',key].join(':'),
        ...(revision?{'If-Match':'"'+revision+'"'}:{})},
      transformRequest:[(_:unknown,h:Record<string,unknown>)=>{
        check();
        if (h['Authori-zation']!=='Bearer '+token) throw invalid();
        return undefined;
      }],
    }));
    check();
    if (!data || data.request_id!==key) throw invalid();
    return data;
  }
  const result=await send();
  if (result.preview!==true || !Array.isArray(result.list) || result.list.length>10) throw invalid();
  const {list,revision}=result;
  if (list.length ? typeof revision!=='string' || !/^[a-f0-9]{64}$/u.test(revision) : revision!==null) throw invalid();
  if (list.some((row,i)=>!Number.isSafeInteger(row.id) || row.id<1 || row.id>2147483647 ||
      (i>0 && row.id<=list[i-1].id) || typeof row.store_name!=='string' || typeof row.spu!=='string' ||
      !Number.isSafeInteger(row.sku_count) || row.sku_count<0 || row.sku_count>10000)) throw invalid();
  const ids=list.map(r=>r.id), confirmation=ids.join(',');
  return {list,confirmation,async confirm(typed:string) {
    if (!revision || !ids.length || typed!==confirmation) throw invalid();
    const saved=await send(revision);
    if (saved.preview!==false || saved.deleted!==true || typeof saved.replayed!=='boolean' ||
        JSON.stringify(saved.ids)!==JSON.stringify(ids)) throw invalid();
    return saved;
  }};
}
