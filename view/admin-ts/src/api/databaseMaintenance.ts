import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

export type Maintenance='optimize'|'repair';
type Receipt={table:string;operation:Maintenance;completed:true;replayed:boolean};
export function mayMaintain(operation:Maintenance,table:string) {
  const session=getAdminSession();
  return !!getToken() && session?.userInfo.division_id===0 && (session.userInfo.level===0 ||
    ['system.view','database_catalog.view','database_'+operation+'.manage'].every(key=>session.uniqueAuth.includes(key)))
    && /^[a-z][a-z0-9_]{0,62}$/u.test(table)
    && !['system_admin','system_role','system_menus','system_log','admin_authority_operation'].includes(table);
}

export async function maintain(operation:Maintenance,table:string,approval_id:string,signal:AbortSignal) {
  const token=getToken(),session=localStorage.getItem('admin_session');
  const check=()=>{
    if (signal.aborted || !mayMaintain(operation,table) || token!==getToken() || session!==localStorage.getItem('admin_session'))
      throw Error('维护权限或会话已变化');
  };
  check();
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(approval_id))
    throw Error('需要有效的单表审批号');
  const body={table,approval_id},options={signal,headers:{'X-Admin-Confirmed':'table-'+operation+':'+table+':'+approval_id}};
  const response=operation==='optimize'
    ? request.put('/system/backup/optimize',body,options)
    : request.put('/system/backup/repair',body,options);
  const receipt=await getData<Receipt>(response);
  check();
  if (receipt?.completed!==true || receipt.operation!==operation || receipt.table!==table || typeof receipt.replayed!=='boolean')
    throw Error('无法核验维护记录');
  return receipt;
}
