import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import type { AdminProduct } from '@/types/admin';

type Target=Pick<AdminProduct,'id'|'type'|'product_type'|'is_del'|'is_show'|'store_name'|'relation_id'>;
type Review={preview:true;id:number;store_name:string;spu:string;sku_count:number;request_id:string;revision:string};
type Receipt={preview:false;id:number;request_id:string;deleted:true;replayed:boolean};

export async function reviewProductPurge(row:Target,signal:AbortSignal) {
  const {id,store_name}=row, token=getToken(), stored=localStorage.getItem('admin_session');
  const key=crypto.randomUUID();
  const invalid=()=>Error('商品或登录状态已变更，请刷新回收站');
  function check() {
    const session=getAdminSession();
    if (signal.aborted || !token || getToken()!==token || localStorage.getItem('admin_session')!==stored ||
      session?.userInfo.division_id!==0 || (session.userInfo.level!==0 &&
        !['product.view','product.manage','product_purge.manage'].every(k=>session.uniqueAuth.includes(k))) ||
      !Number.isSafeInteger(id) || id<1 || id>2147483647 || row.id!==id || row.store_name!==store_name ||
      row.type!==0 || row.product_type!==0 || row.relation_id!==0 || row.is_del!==1 || row.is_show!==0) throw invalid();
  }
  async function send(revision?:string) {
    check();
    const result=await getData<Review|Receipt>(request.delete(`/product/product/thorough/${id}`,{
      signal, headers:{'Idempotency-Key':key,'X-Admin-Confirmed':['product-purge',id,revision??'preview',key].join(':'),
        ...(revision?{'If-Match':'"'+revision+'"'}:{})},
    }));
    check();
    if (result?.id!==id || result.request_id!==key) throw invalid();
    return result;
  }
  const data=await send();
  if (data.preview!==true || data.store_name!==store_name || typeof data.spu!=='string' ||
      !Number.isSafeInteger(data.sku_count) || data.sku_count<0 || data.sku_count>10000 ||
      typeof data.revision!=='string' || !/^[a-f0-9]{64}$/.test(data.revision)) throw invalid();
  const {revision,sku_count,spu}=data;
  return {id,store_name,sku_count,spu,async confirm(typed:string) {
    if (typed!==String(id)) throw invalid();
    const result=await send(revision);
    if (result.preview!==false || result.deleted!==true || typeof result.replayed!=='boolean') throw invalid();
    return result;
  }};
}
