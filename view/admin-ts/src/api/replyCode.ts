import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

type Code = { id: number; status: 'ready' | 'pending'; url: string };
const prefix = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=';
const invalid = () => Error('回复二维码响应无效');

function validImage(url: string) {
  if (!url.startsWith(prefix) || url.length > 255) return false;
  try {
    const ticket = decodeURIComponent(url.slice(prefix.length));
    return /^[!-~]+$/u.test(ticket) && prefix + encodeURIComponent(ticket) === url;
  } catch { return false; }
}

export async function downloadReplyCode(id: number, signal?: AbortSignal): Promise<Code> {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw Error('回复编号无效');
  const token = getToken();
  const current = () => !!token && token === getToken() && !signal?.aborted;
  if (!current()) throw Error('请重新登录后查询');
  const data = await getData<Code>(request.get(`/app/wechat/code_reply/${id}`, { signal }));
  if (!current() || !data || data.id !== id || typeof data.url !== 'string' ||
    !(data.status === 'pending' && data.url === '' || data.status === 'ready' && validImage(data.url))) throw invalid();
  return { id, status: data.status, url: data.url };
}
