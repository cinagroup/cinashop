import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import { confirmBackup, validBackupSelection, type BackupSelection } from '../../../common/backupDownload';

export function mayDownloadBackup() {
  const session = getAdminSession();
  return !!getToken() && session?.userInfo.division_id === 0 && (session.userInfo.level === 0 ||
    ['system.view','database_catalog.view','database_backups.view','database_backup_download.manage']
      .every(key=>session.uniqueAuth.includes(key)));
}

export async function downloadBackup(file:BackupSelection, signal:AbortSignal) {
  const {name,size,uploaded_at} = file;
  const token = getToken(), session = localStorage.getItem('admin_session');
  const check = () => {
    if (signal.aborted || !mayDownloadBackup() || token !== getToken() || session !== localStorage.getItem('admin_session'))
      throw Error('请重新登录后再下载');
  };
  check();
  if (!validBackupSelection(file)) throw Error('所选文件不支持下载');
  let expected = '', extension = '.age';
  const bytes = await getData<ArrayBuffer>(request.get('/backup/download',{
    params:{name,size,uploaded_at},signal,responseType:'arraybuffer',
    headers:{'X-Admin-Confirmed':confirmBackup(file)},
    transformResponse:[(value:ArrayBuffer,headers)=>{
      if (!(value instanceof ArrayBuffer)) throw Error('备份响应无效');
      if (/^application\/json\b/iu.test(String(headers['content-type'])) && value.byteLength <= 4096)
        return JSON.parse(new TextDecoder().decode(value));
      if (name.endsWith('.backup') && headers['content-disposition'] === 'attachment; filename="'+name+'.jwe"') extension='.jwe';
      if (headers['content-type'] !== 'application/octet-stream'
        || headers['content-disposition'] !== 'attachment; filename="'+name+extension+'"') throw Error('备份响应不匹配');
      expected = String(headers['x-backup-sha256']);
      return {status:200,data:value};
    }],
  }));
  check();
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength !== size || !/^[a-f0-9]{64}$/u.test(expected))
    throw Error('备份下载不完整');
  const digest = await crypto.subtle.digest('SHA-256',bytes);
  check();
  if (Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('') !== expected)
    throw Error('备份校验失败');
  return {name:name+extension,blob:new Blob([bytes],{type:'application/octet-stream'})};
}
