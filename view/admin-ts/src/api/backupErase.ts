import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import { confirmErase, validBackupSelection, type BackupSelection } from '../../../common/backupDownload';

export function mayEraseBackup() {
  const session = getAdminSession();
  return !!getToken() && session?.userInfo.division_id === 0 && (session.userInfo.level === 0 ||
    ['system.view','database_catalog.view','database_backups.view','database_backup_erase.manage']
      .every(key=>session.uniqueAuth.includes(key)));
}

export async function eraseBackup(file:BackupSelection, signal:AbortSignal) {
  const {name,size,uploaded_at} = file;
  const token = getToken(), session = localStorage.getItem('admin_session');
  const check = () => {
    if (signal.aborted || !mayEraseBackup() || token !== getToken() || session !== localStorage.getItem('admin_session'))
      throw Error('会话已变化，请核对归档记录');
  };
  check();
  if (!validBackupSelection(file)) throw Error('所选文件不支持擦除');
  const result = await getData<BackupSelection & {erased:boolean}>(request.delete('/system/backup/del_file',{
    data:{name,size,uploaded_at},signal,headers:{'X-Admin-Confirmed':confirmErase(file)},
  }));
  check();
  if (result?.erased !== true || result.name !== name || result.size !== size || result.uploaded_at !== uploaded_at)
    throw Error('无法确认擦除结果');
}
