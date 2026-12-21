import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

type Receipt = { request_id: string; cleared: number; more: boolean; replayed: boolean };

export const archiveConfirmation = '确认归档90天前的平台旧操作日志';

export function mayArchiveLogs() {
  const session = getAdminSession();
  return !!getToken() && session?.userInfo.division_id === 0 && (session.userInfo.level === 0 ||
    ['system_log_archive.manage','system.manage','log.view'].every(key => session.uniqueAuth.includes(key)));
}

export async function archiveSystemLogs(id: string, confirmation: string, signal: AbortSignal) {
  const token = getToken(), session = localStorage.getItem('admin_session');
  const active = () => !signal.aborted && mayArchiveLogs() && token === getToken() && session === localStorage.getItem('admin_session');
  if (!active() || confirmation !== archiveConfirmation ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id))
    throw Error('请重新核对清理范围和账号');
  const data = await getData<Receipt>(request.get('/system/refresh_cache/log', {
    headers: { 'Idempotency-Key': id, 'X-Admin-Confirmed': 'archive-platform-logs:90:200:' + id }, signal,
  }));
  if (!active() || data?.request_id !== id || typeof data.replayed !== 'boolean' || typeof data.more !== 'boolean'
    || !Number.isSafeInteger(data.cleared) || data.cleared < 0 || data.cleared > 200 || (data.more && data.cleared !== 200))
    throw Error('请核对日志归档回执');
  return data;
}
