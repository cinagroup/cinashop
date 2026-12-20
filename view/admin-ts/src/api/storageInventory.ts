import request,{getData} from '@/utils/request';
import {getAdminSession,getToken} from '@/utils/auth';

type Common={request_id:string;type:number;runtime_authority:false;total:number};
type Preview=Common & {preview:true;revision:string;additions:Array<{name:string;region:string}>};
type Receipt=Common & {preview:false;added:number;replayed:boolean};
const invalid=()=>Error('同步清单或登录状态已变化，请重新核对');

export async function previewInventory(type:number,signal:AbortSignal) {
  const token=getToken(),session=localStorage.getItem('admin_session'),key=crypto.randomUUID();
  function check(){
    const live=getAdminSession();
    if(![2,3,4].includes(type) || signal.aborted || !session || !token || token!==getToken() ||
      session!==localStorage.getItem('admin_session') || live?.userInfo.division_id!==0 ||
      (live.userInfo.level!==0 && !['attachment.manage','storage_sync.manage'].every(k=>live.uniqueAuth.includes(k))))throw invalid();
  }
  async function send<T extends Common>(revision?:string){
    check();
    const headers={'Idempotency-Key':key,'X-Admin-Confirmed':['storage-sync',type,revision??'preview',key].join(':'),
      ...(revision?{'If-Match':'"'+revision+'"'}:{})};
    const data=await getData<T>(request.put(`/setting/config/storage/synch/${type}`,undefined,{headers,signal}));
    check();
    if(data?.request_id!==key || data.type!==type || data.runtime_authority!==false ||
      !Number.isSafeInteger(data.total) || data.total<1 || data.total>1000)throw invalid();
    return data;
  }
  const info=await send<Preview>();
  if(info.preview!==true || typeof info.revision!=='string' || !/^[1-9]\d{9}\.[a-f0-9]{64}$/u.test(info.revision) ||
    !Array.isArray(info.additions) || info.additions.length>info.total ||
    info.additions.some((row,index)=>typeof row?.name!=='string'|| !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/u.test(row.name) ||
      (index>0 && row.name<=info.additions[index-1].name) || typeof row.region!=='string' ||
      !/^[a-z][a-z0-9-]{0,62}$/u.test(row.region)))throw invalid();
  const {revision,total}=info,added=info.additions.length;
  return {type,total,additions:info.additions,async confirm(){
    if(!added)throw invalid();
    const result=await send<Receipt>(revision);
    if(result.preview!==false || result.total!==total || result.added!==added ||
      typeof result.replayed!=='boolean')throw invalid();
    return result;
  }};
}
