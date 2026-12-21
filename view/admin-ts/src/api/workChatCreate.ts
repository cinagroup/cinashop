import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

export type ChatChoice={key:string;owner:string;staff:string;name:string;count:number};
type Review={groups:ChatChoice[];issued_at:number;revision:string};
type Result={id:number;request_id:string;replayed:boolean;assigned:true;group_count:number};
export function mayAssign(){
  const s=getAdminSession();
  return !!getToken() && s?.userInfo.division_id===0 && (s.userInfo.level===0 ||
    ['enterprise_wechat.manage','work_history.view','work_chat_template_create.manage'].every(k=>s.uniqueAuth.includes(k)));
}

export async function reviewChat(active:()=>boolean,signal:AbortSignal) {
  const token=getToken(),session=localStorage.getItem('admin_session');
  const invalid=()=>Error('群聊范围或会话无效，请重新核对');
  function check() {
    if (!active() || signal.aborted || !mayAssign() || session!==localStorage.getItem('admin_session')
      || token!==getToken()) throw invalid();
  }
  check();
  const options=await getData<Review>(request.get('/work/group_template_chat',{
    signal,headers:{'X-Admin-Confirmed':'review-work-chat'},
  }));
  check();
  const opaque=(s:string)=>typeof s==='string' && /^[0-9a-f]{32}$/u.test(s);
  if (!options || !Number.isInteger(options.issued_at) || options.issued_at<=0
    || typeof options.revision!=='string' || !/^[0-9a-f]{64}$/u.test(options.revision)
    || !Array.isArray(options.groups) || options.groups.length>1000
    || options.groups.some(g=>!g || !opaque(g.key) || !opaque(g.owner) || typeof g.name!=='string' || !g.name
      || typeof g.staff!=='string' || !g.staff || !Number.isInteger(g.count) || g.count<2)
    || new Set(options.groups.map(g=>g.key)).size!==options.groups.length) throw invalid();
  const {revision,issued_at}=options;
  const prepare=(draft:{name:string;content:string;groups:string[]})=>{
    check();
    const {name,content,groups}=draft,count=groups.length;
    const selected=options.groups.filter(g=>groups.includes(g.key));
    if (!count || count>10 || selected.length!==count || new Set(selected.map(g=>g.owner)).size!==1
      || !name.trim() || !content.trim() || new TextEncoder().encode(content).length>4000) throw invalid();
    const body=JSON.stringify({name,content,groups,issued_at}),key=crypto.randomUUID();
    return async()=>{
      check();
      const result=await getData<Result>(request.post('/work/group_template_chat',body,{signal,headers:{
        'Content-Type':'application/json','Idempotency-Key':key,'If-Match':'"'+revision+'"','X-Admin-Confirmed':'create-work-chat:'+key,
      }}));
      check();
      if (!result || !Number.isInteger(result.id) || result.id<=0 || result.request_id!==key || result.group_count!==count
        || typeof result.replayed!=='boolean' || result.assigned!==true) throw invalid();
      return result;
    };
  };
  return {options,prepare};
}
