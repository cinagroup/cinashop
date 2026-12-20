import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import type { EnterpriseWechatRow } from './enterpriseWechat';

export function mayRemoveChat(row:EnterpriseWechatRow) {
  const session=getAdminSession();
  return row?.type===1 && row.send_type===0 && row.has_failure_detail===false
    && Number.isInteger(row.id) && Number(row.id)>0 && Number(row.id)<=2147483647
    && !!getToken() && session?.userInfo.division_id===0 && (session.userInfo.level===0 ||
      ['enterprise_wechat.manage','work_history.view','work_chat_template_delete.manage']
        .every(key=>session.uniqueAuth.includes(key)));
}

export async function removeLocalChat(row:EnterpriseWechatRow,active:()=>boolean,signal:AbortSignal) {
  const token=getToken(),session=localStorage.getItem('admin_session'),id=Number(row.id);
  const invalid=()=>Error('模板或权限已变化，请刷新群发历史后核对');
  function check() {
    if (!active() || signal.aborted || token!==getToken() || session!==localStorage.getItem('admin_session')
      || !mayRemoveChat(row) || id!==row.id) throw invalid();
  }
  check();
  const response=await request.get(`/work/group_template_chat/${id}`,{
    signal,headers:{'X-Admin-Confirmed':'review-chat-template:'+id},
  });
  check();
  const data=response.data?.data,tag=response.headers.etag;
  if (response.data?.status!==200 || !data || data.type!==1 || data.id!==id || data.send_type!==0
    || data.has_failure_detail!==false || data.name!==row.name || !data.name
    || data.template_type!==row.template_type || data.send_time!==row.send_time || data.update_time!==row.update_time
    || data.catalog_authority!=='postgresql_imported_history' || typeof tag!=='string'
    || !/^"[0-9a-f]{64}"$/u.test(tag)) throw invalid();
  if (!window.confirm('永久删除本地未发送模板「'+data.name+'」 (#'+id+')？此操作不能撤回企业微信已安排的发送。')) return false;
  check();
  const key=crypto.randomUUID();
  const result=await getData<{id:number;type:number;request_id:string;replayed:boolean}>(
    request.delete(`/work/group_template_chat/${id}`,{signal,headers:{
      'X-Admin-Confirmed':'delete-chat-template:'+id,'If-Match':tag,'Idempotency-Key':key,
    }}));
  check();
  if (result?.id!==id || result.type!==1 || result.request_id!==key || typeof result.replayed!=='boolean') throw invalid();
  return true;
}
