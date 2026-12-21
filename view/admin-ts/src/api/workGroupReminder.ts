import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import type { EnterpriseWechatRow } from './enterpriseWechat';

type Choice = { task_id:number; pending:number; members:number };
const positive = (value:unknown) => Number.isInteger(value) && Number(value)>0 && Number(value)<=2147483647;

export function mayRemind(row:EnterpriseWechatRow) {
  const session=getAdminSession();
  return (row?.type===0 || row?.type===1) && row.send_type===1 && positive(row.id)
    && !!getToken() && session?.userInfo.division_id===0 && (session.userInfo.level===0 ||
      ['enterprise_wechat.manage','work_history.view','work_group_reminder.manage']
        .every(key=>session.uniqueAuth.includes(key)));
}

export async function remindMembers(row:EnterpriseWechatRow,active:()=>boolean,signal:AbortSignal) {
  const token=getToken(), session=localStorage.getItem('admin_session'), {id,type}=row;
  const invalid=()=>Error('任务或权限已变化，请刷新群发历史后核对');
  function check() {
    if (!active() || signal.aborted || token!==getToken() || session!==localStorage.getItem('admin_session')
      || !mayRemind(row) || id!==row.id || type!==row.type) throw invalid();
  }
  check();
  const options={signal,headers:{'X-Admin-Confirmed':'review-work-reminder:'+type+':'+id}};
  const response=type===0 ? await request.get(`/work/group_template/${id}`,options)
    : await request.get(`/work/group_template_chat/${id}`,options);
  check();
  const data=response.data?.data;
  if (response.data?.status!==200 || !data?.reminder || data.id!==id || data.type!==type || data.send_type!==1
    || data.name!==row.name || !data.name || data.template_type!==row.template_type
    || data.send_time!==row.send_time || data.update_time!==row.update_time
    || data.catalog_authority!=='postgresql_imported_history') throw invalid();
  const {choices,revision,issued_at}=data.reminder;
  if (!Array.isArray(choices) || choices.length>32 || !positive(issued_at)
    || typeof revision!=='string' || !/^[0-9a-f]{64}$/u.test(revision)
    || choices.some(c=>!positive(c?.task_id) || !positive(c.pending) || !positive(c.members)
      || c.pending>c.members || c.members>2000) || new Set(choices.map(c=>c.task_id)).size!==choices.length) throw invalid();
  if (!choices.length) return 'complete';
  const label=(c:Choice)=>'任务 #'+c.task_id+'，共 '+c.members+' 人，待发送 '+c.pending+' 人';
  let choice:Choice=choices[0];
  if (choices.length>1) {
    const number=window.prompt('请选择一条消息，输入序号\n'+choices.map((c,i)=>(i+1)+'. '+label(c)).join('\n'));
    if (number===null) return 'cancelled';
    if (!/^[1-9][0-9]?$/u.test(number) || !choices[Number(number)-1]) throw invalid();
    choice=choices[Number(number)-1];
  }
  check();
  if (!window.confirm('「'+data.name+'」'+label(choice)+'。确认通过企业微信提醒待发送成员？')) return 'cancelled';
  check();
  const key=crypto.randomUUID(), task_id=choice.task_id;
  const result=await getData<{id:number;type:number;task_id:number;request_id:string;replayed:boolean;reminded:boolean}>(
    request.post('/work/group_template/sendMessage',{id,type,task_id,issued_at},{signal,headers:{
      'X-Admin-Confirmed':['remind-group',type,id,task_id,key].join(':'),'If-Match':'"'+revision+'"','Idempotency-Key':key,
    }}));
  check();
  if (result?.id!==id || result.type!==type || result.task_id!==task_id || result.request_id!==key
    || result.reminded!==true || typeof result.replayed!=='boolean') throw invalid();
  return 'confirmed';
}
