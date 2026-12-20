import request, { getData } from '@/utils/request';

type Choice={id:number;name:string;domain:string;region:string};
export type StorageProfile={type:number;request_id:string;revision:string;expires_at:number;method:'POST';
  action:string;runtime_authority:false;fields:{field:string;value:string}[];choices:Choice[]};
type Receipt={type:number;id:number;request_id:string;runtime_authority:false;replayed:boolean;cache_status:'pending'|'cleared'};
const invalid=()=>Error('历史存储配置已变化，请重新核对');
export async function loadProfile(type:number,signal:AbortSignal) {
  if (signal.aborted || ![2,3,4].includes(type)) throw invalid();
  const form=await getData<StorageProfile>(request.get(`/setting/config/storage/form/${type}`,{signal}));
  const prefix=['qiniu_','','tengxun_'][type-2];
  if (signal.aborted || form?.type!==type || form.runtime_authority!==false || form.method!=='POST'
    || form.action!=='setting/config/storage/config' || !Number.isSafeInteger(form.expires_at) || form.expires_at<=Date.now()/1000
    || !/^[a-f0-9]{64}$/u.test(form.revision) || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(form.request_id)
    || !Array.isArray(form.fields) || form.fields.length!==3 || ['uploadUrl','storage_name','storage_region']
      .some((field,i)=>form.fields[i]?.field!==prefix+field || typeof form.fields[i].value!=='string')
    || !Array.isArray(form.choices) || !form.choices.length || form.choices.length>100
    || form.choices.some(c=>!Number.isSafeInteger(c.id) || c.id<1 || !/^https:\/\/[a-z0-9.-]+$/u.test(c.domain)
      || !/^[a-z0-9-]{3,63}$/u.test(c.name) || !/^[a-zA-Z0-9_-]{1,63}$/u.test(c.region))
    || new Set(form.choices.map(c=>c.id)).size!==form.choices.length) throw invalid();
  return form;
}
export async function saveProfile(form:StorageProfile,id:number,signal:AbortSignal) {
  const {type,revision,request_id,expires_at}=form;
  if (signal.aborted || expires_at<=Date.now()/1000 || !form.choices.some(row=>row.id===id)) throw invalid();
  const result=await getData<Receipt>(request.post('/setting/config/storage/config',{type,id,revision,request_id,expires_at},
    {signal,headers:{'X-Admin-Confirmed':['storage-profile',type,id,request_id].join(':')}}));
  if (signal.aborted || result?.type!==type || result.id!==id || result.request_id!==request_id || result.runtime_authority!==false
    || typeof result.replayed!=='boolean' || !['pending','cleared'].includes(result.cache_status)) throw invalid();
  return result;
}
