import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

export type StorageStatusRow = {
  blocked:null|'references'|'missing_domain'|'duplicate_domain'|'active_peer';
  id:number; type:number; name:string; status:0|1; next:0|1; request_id:string; revision:string;
};
type Page = {count:number;list:StorageStatusRow[];runtime_authority:false;page:number;limit:20};
type Receipt = {id:number;status:number;request_id:string;replayed:boolean;runtime_authority:false};
const invalid = () => Error('历史存储状态已变化，请刷新核对');
const valid = (row:StorageStatusRow) => Number.isSafeInteger(row?.id) && row.id>0 && row.id<=2147483647
  && (row.blocked===null || ['references','missing_domain','duplicate_domain','active_peer'].includes(row.blocked))
  && [2,3,4].includes(row.type) && typeof row.name==='string' && !!row.name.trim()
  && !/[<>\p{Cc}\p{Cf}]/u.test(row.name) && [0,1].includes(row.status) && row.next===1-row.status
  && typeof row.request_id==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(row.request_id)
  && typeof row.revision==='string' && /^[a-f0-9]{64}$/u.test(row.revision);

export function storageStatusClient() {
  const token = getToken(), session = localStorage.getItem('admin_session');
  function current() {
    const live = getAdminSession();
    return !!token && token===getToken() && !!session && session===localStorage.getItem('admin_session')
      && live?.userInfo.division_id===0 && (live.userInfo.level===0 ||
        ['attachment.manage','storage_status.manage'].every(key=>live.uniqueAuth.includes(key)));
  }
  const check = (signal:AbortSignal) => { if (signal.aborted || !current()) throw invalid(); };
  async function list(page:number,signal:AbortSignal) {
    check(signal);
    if (!Number.isInteger(page) || page<1 || page>501) throw invalid();
    const result = await getData<Page>(request.get('/setting/config/storage',{params:{prepare_status:1,page},signal}));
    check(signal);
    if (result?.runtime_authority!==false || result.page!==page || result.limit!==20 ||
      !Number.isSafeInteger(result.count) || result.count<0 || !Array.isArray(result.list) ||
      result.list.length!==Math.min(20,Math.max(0,result.count-(page-1)*20)) ||
      result.list.some((row,i)=>!valid(row) || i>0 && row.id>=result.list[i-1].id)) throw invalid();
    return result;
  }
  async function change(row:StorageStatusRow,confirmed:string,signal:AbortSignal) {
    check(signal);
    if (!valid(row) || row.blocked!==null || confirmed!==row.name) throw invalid();
    const {id,next,request_id,revision} = row;
    const result = await getData<Receipt>(request.put(`/setting/config/storage/status/${id}`,undefined,{
      signal, headers:{'If-Match':'"'+revision+'"','Idempotency-Key':request_id,'X-Admin-Confirmed':'storage-status:'+id+':'+next},
    }));
    check(signal);
    if (result?.id!==id || result.request_id!==request_id || result.status!==next ||
      result.runtime_authority!==false || typeof result.replayed!=='boolean') throw invalid();
    return result;
  }
  return {current,list,change};
}
