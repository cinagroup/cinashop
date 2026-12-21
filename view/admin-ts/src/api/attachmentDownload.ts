import type { AttachmentItem } from './attachment';
import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

const formats = new Map([['image/png','png'],['image/jpeg','jpg'],['image/gif','gif'],['image/webp','webp']]);

export function downloadableImage(item: AttachmentItem) {
  return Number.isSafeInteger(item.att_id) && item.att_id > 0 && item.att_id <= 2147483647 &&
    item.type === 1 && item.module_type === 1 && item.relation_id === 0 && item.file_type === 1 &&
    item.canonical_url === '/api/assets/' + item.att_id && formats.has(item.att_type) &&
    Number.isSafeInteger(item.raw_size) && item.raw_size > 0 && item.raw_size <= 10 * 1024 * 1024;
}

export async function downloadImage(item: AttachmentItem, signal: AbortSignal) {
  const token = getToken(), stored = localStorage.getItem('admin_session');
  function check() {
    const session = getAdminSession();
    if (!token || signal.aborted || token !== getToken() || stored !== localStorage.getItem('admin_session') ||
      session?.userInfo.division_id !== 0 || (session.userInfo.level !== 0 &&
      !['attachment.view','attachment_download.view'].every(key => session.uniqueAuth.includes(key))))
      throw Error('下载权限已变更');
  }
  check();
  if (!downloadableImage(item)) throw Error('请选择平台素材中心原图');
  const { att_id, raw_size } = item;
  const name = `image-${att_id}.${formats.get(item.att_type)}`;
  const bytes = await getData<ArrayBuffer>(request.get('/download', {
    signal, params:{ att_id }, responseType:'arraybuffer',
    transformResponse:[(value:ArrayBuffer,headers) => {
      if (!(value instanceof ArrayBuffer)) throw Error('下载响应无效');
      if (/^application\/json\b/iu.test(String(headers['content-type'])) && value.byteLength <= 4096)
        return JSON.parse(new TextDecoder().decode(value));
      if (headers['content-type'] !== 'application/octet-stream' ||
        headers['content-disposition'] !== `attachment; filename="${name}"`) throw Error('下载文件不匹配');
      return {status:200,data:value};
    }],
  }));
  check();
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength !== raw_size) throw Error('下载文件大小不匹配');
  const url = URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
  try {
    const link = document.createElement('a');
    link.download = name;
    link.href = url;
    link.click();
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
