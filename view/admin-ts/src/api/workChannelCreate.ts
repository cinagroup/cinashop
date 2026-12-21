import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

type Choice={key:string;name:string};
export type ChannelReview={issued_at:number;revision:string;members:Choice[];tags:Choice[];categories:Choice[]};
export type ChannelDraft={
  name:string; cate_id:number; status:0|1; type:0|1; userids:string[]; reserve_userid:string[];
  cycle:{userids:string[];wokr_time:number[];start_time:string;end_time:string}[];
  skip_verify:0|1; label_id:string[]; welcome_type:0|1; welcome_words:[]|{text:{content:string};attachments:[]};
  add_upper_limit:0|1; useridLimit:{userid:string;max:number}[];
};
export type ChannelResult={id:number;request_id:string;replayed:boolean;status:number;remote_created:boolean;qr_code:string};
export function mayCreateChannel(){
  const s=getAdminSession();
  return !!getToken() && s?.userInfo.division_id===0 && (s.userInfo.level===0 ||
    ['enterprise_wechat.manage','work_history.view','work_channel_create.manage'].every(k=>s.uniqueAuth.includes(k)));
}

export async function reviewChannel(active:()=>boolean,signal:AbortSignal) {
  const token=getToken(),session=localStorage.getItem('admin_session');
  const invalid=()=>Error('渠道范围或会话无效，请重新核对');
  function check() {
    if (!active() || signal.aborted || !mayCreateChannel() || session!==localStorage.getItem('admin_session')
      || token!==getToken()) throw invalid();
  }
  check();
  const options=await getData<ChannelReview>(request.get('/work/channel/code',{
    signal,headers:{'X-Admin-Confirmed':'review-work-channel'},
  }));
  check();
  if (!options || !Number.isInteger(options.issued_at) || options.issued_at<=0
    || typeof options.revision!=='string' || !/^[0-9a-f]{64}$/u.test(options.revision)) throw invalid();
  for (const group of ['members','categories','tags'] as const) {
    const items=options[group];
    const key=group==='categories'?/^[1-9][0-9]{0,9}$/u:/^[0-9a-f]{32}$/u;
    if (!Array.isArray(items) || items.length>1000 || items.some(item=>!item || typeof item.name!=='string'
      || !item.name || typeof item.key!=='string' || !key.test(item.key)) || new Set(items.map(item=>item.key)).size!==items.length)
      throw invalid();
  }
  const {revision,issued_at}=options;
  const prepare=(draft:ChannelDraft)=>{
    check();
    const body=JSON.stringify({author:draft,issued_at}),status=draft.status,key=crypto.randomUUID();
    return async()=>{
      check();
      const result=await getData<ChannelResult>(request.post('/work/channel/code',body,{signal,headers:{
        'Content-Type':'application/json','Idempotency-Key':key,'If-Match':'"'+revision+'"','X-Admin-Confirmed':'create-work-channel:'+key,
      }}));
      check();
      if (!result || !Number.isInteger(result.id) || result.id<=0 || result.request_id!==key || result.status!==status
        || typeof result.replayed!=='boolean' || result.remote_created!==(status===1) || typeof result.qr_code!=='string'
        || (status===0 ? result.qr_code!=='' : !/^https:\/\/(?:wework\.qpic\.cn|work\.weixin\.qq\.com)\/[A-Za-z0-9_./?&=%+-]+$/u.test(result.qr_code)))
        throw invalid();
      return result;
    };
  };
  return {options,prepare};
}
