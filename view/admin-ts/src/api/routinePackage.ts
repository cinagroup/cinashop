import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';
import { routinePage, routineFilename, type RoutinePage } from '../../../common/routinePackage';

function guard(signal?:AbortSignal) {
  const token = getToken(), session = localStorage.getItem('admin_session');
  if (!token || !session || signal?.aborted) throw Error('请登录后访问小程序下载');
  return () => {
    if (token !== getToken() || session !== localStorage.getItem('admin_session') || signal?.aborted)
      throw Error('登录状态已变化，请刷新下载页');
  };
}

export async function routineInfo(signal?:AbortSignal) {
  const check = guard(signal);
  const data = await getData(request.get('/app/routine/info',{signal}));
  check();
  return routinePage(data);
}

export async function routineDownload(page:RoutinePage,live:0|1,signal?:AbortSignal) {
  const check = guard(signal);
  const {revision,version,packages} = routinePage(page);
  const selected = packages.find(entry=>entry.live===live);
  if (!selected) throw Error('未提供所选小程序包');
  const bytes = await getData<ArrayBuffer>(request.post('/app/routine/download',{revision,live},{
    signal,responseType:'arraybuffer',
    transformResponse:[(value:ArrayBuffer,headers)=>{
      if (!(value instanceof ArrayBuffer)) throw Error('下载响应无效');
      if (headers['content-type'] === 'application/zip') return {status:200,data:value};
      if (/^application\/json\b/iu.test(String(headers['content-type'])) && value.byteLength <= 4096)
        return JSON.parse(new TextDecoder().decode(value));
      throw Error('下载响应无效');
    }],
  }));
  check();
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength !== selected.bytes) throw Error('小程序包长度不符');
  const digest = await crypto.subtle.digest('SHA-256',bytes);
  check();
  if (Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('') !== selected.sha256)
    throw Error('小程序包校验失败');
  return {name:routineFilename(version,live),blob:new Blob([bytes],{type:'application/zip'})};
}
