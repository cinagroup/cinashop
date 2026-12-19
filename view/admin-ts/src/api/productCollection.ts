import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';
import { collectionIntent, collectionPreview } from '../../../common/productCollection';

type Receipt = { url:string; request_id:string; product:unknown };

/** Keep the request_id of the confirmed intent on any failure. Do not auto-retry a quota-bearing request. */
export async function collectProduct(input: {url:string; request_id:string; confirm:string}, signal?:AbortSignal) {
  const body = collectionIntent(input);
  const token = getToken(), session = localStorage.getItem('admin_session');
  if (!token || !session || signal?.aborted) throw Error('请登录后采集');
  const result = await getData<Receipt>(request.post('/product/copy', body, { signal }));
  if (token !== getToken() || session !== localStorage.getItem('admin_session') || signal?.aborted)
    throw Error('采集会话已变化，请核对采集记录');
  if (result?.request_id !== body.request_id || result.url !== body.url) throw Error('采集结果与请求不符');
  return { request_id:body.request_id, url:body.url, product:collectionPreview(result.product,'preview') };
}
