import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

type Result = { request_id: string; count: number };
export type OriginPreview = Result & { preview: true; revision: string; from: string; to: string };
type Receipt = Result & { preview: false; replayed: boolean };

export function mayChangeUploadOrigin() {
  const session = getAdminSession();
  return !!getToken() && session?.userInfo.division_id === 0 && (session.userInfo.level === 0 ||
    ['attachment.view','attachment.manage','system.manage','upload_origin.manage'].every(k => session.uniqueAuth.includes(k)));
}

export async function uploadOrigin(url: string, id: string, signal: AbortSignal, review?: OriginPreview) {
  const token = getToken(), stored = localStorage.getItem('admin_session');
  const active = () => !signal.aborted && mayChangeUploadOrigin() && token === getToken()
    && stored === localStorage.getItem('admin_session');
  if (!active() || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id)
    || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,63}$/u.test(url) || url.length > 160
    || (review && (review.request_id !== id || review.to !== url || !review.count || !/^[a-f0-9]{64}$/u.test(review.revision))))
    throw Error('请重新核对上传域名和账号');
  const data = await getData<OriginPreview | Receipt>(request.post('/system/replace_site_url', { url }, {
    signal, headers: {
      'Idempotency-Key': id,
      'X-Admin-Confirmed': ['upload-origin', review?.revision ?? 'preview', id].join(':'),
      ...(review ? { 'If-Match': '"' + review.revision + '"' } : {}),
    },
  }));
  if (!active() || data?.request_id !== id || !Number.isSafeInteger(data.count) || data.count < 0 || data.count > 5000)
    throw Error('请核实维护请求及附件数量');
  if (review) {
    if (data.preview !== false || typeof data.replayed !== 'boolean' || data.count !== review.count)
      throw Error('更换回执与预览不符');
  } else if (data.preview !== true || data.to !== url || data.from === url || typeof data.from !== 'string'
    || !/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,63}$/u.test(data.from) || typeof data.revision !== 'string'
    || !/^[a-f0-9]{64}$/u.test(data.revision)) throw Error('域名预览无效');
  return data;
}
