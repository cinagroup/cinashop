import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';
import { collectionSaveInput, type CollectionSave } from '../../../common/productCollectionSave';

type Receipt = { request_id:string; id:number; replayed:boolean };

/** Retain the same preview and local choices when retrying an interrupted save. */
export async function saveCollectedProduct(input:CollectionSave, signal?:AbortSignal) {
  const body = collectionSaveInput(input);
  const token = getToken(), session = localStorage.getItem('admin_session');
  if (!token || !session || signal?.aborted) throw Error('请登录后保存');
  const result = await getData<Receipt>(request.post('/product/crawl/save',body,{signal}));
  if (token !== getToken() || session !== localStorage.getItem('admin_session') || signal?.aborted)
    throw Error('保存会话已变化，请核对商品记录');
  if (result?.request_id !== body.request_id || !Number.isSafeInteger(result.id) || result.id <= 0
    || result.id > 2147483647 || typeof result.replayed !== 'boolean') throw Error('保存结果与请求不符');
  return result;
}
