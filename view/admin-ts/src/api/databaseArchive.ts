import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import { validBackupSelection, type BackupSelection } from '../../../common/backupDownload';
import { archiveConfirmation, eligible, type Action } from '../../../common/tableArchive';

type Receipt={table:string;name:string;operation:Action;completed:true;replayed:boolean};
export function mayArchive(action:Action,table?:string) {
  const session=getAdminSession();
  const permission=action==='backup'?'database_backup_create.manage':'database_backup_import.manage';
  return !!getToken() && session?.userInfo.division_id===0 && (table===undefined || eligible(table))
    && (session.userInfo.level===0 || ['system.view','database_catalog.view','database_backups.view',permission]
      .every(key=>session.uniqueAuth.includes(key)));
}

export async function archive(table:string,selection:string|BackupSelection,approval_id:string,signal:AbortSignal) {
  const file=typeof selection==='string'?undefined:selection;
  const name=typeof selection==='string'?selection:selection.name;
  const action=file?'import':'backup';
  const token=getToken(),session=localStorage.getItem('admin_session');
  const check=()=>{
    if (signal.aborted || !mayArchive(action,table) || token!==getToken() || session!==localStorage.getItem('admin_session'))
      throw Error('归档权限或会话已变化');
  };
  check();
  if (!name.endsWith('.backup') || !validBackupSelection(file??{name,size:128,uploaded_at:1})
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/u.test(approval_id))
    throw Error('请核对文件名和审批号');
  const body={table,name,approval_id,...(file?{size:file.size,uploaded_at:file.uploaded_at}:{})};
  const options={signal,headers:{'X-Admin-Confirmed':archiveConfirmation(action,table,name,approval_id,file)}};
  const response=action==='backup'
    ? request.put('/system/backup/backup',body,options)
    : request.post('/system/backup/import',body,options);
  const receipt=await getData<Receipt>(response);
  check();
  if (receipt?.completed!==true || receipt.operation!==action || receipt.table!==table || receipt.name!==name
    || typeof receipt.replayed!=='boolean') throw Error('无法核验归档回执');
  return receipt;
}
