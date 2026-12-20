import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';
import { collectionIntent, collectionPreview } from '../../../common/productCollection';
import { crawlSummary } from '../../../common/productCrawl';

type Preview = { request_id: string; url: string; product: unknown; summary: ReturnType<typeof crawlSummary> };

export async function crawlProduct(input: { request_id: string; url: string; confirm: string }, signal: AbortSignal) {
  const body = collectionIntent(input);
  const token = getToken(), session = localStorage.getItem('admin_session');
  if (!token || !session || signal.aborted) throw Error('请登录后采集');
  const result = await getData<Preview>(request.post('/product/crawl', body, { signal }));
  if (token !== getToken() || session !== localStorage.getItem('admin_session') || signal.aborted
    || result?.request_id !== body.request_id || result.url !== body.url) throw Error('采集会话或商品已变化');
  const product = collectionPreview(result.product, 'preview');
  const summary = crawlSummary(body.url, product);
  if (!result.summary || Object.entries(summary).some(([key,value]) => result.summary[key as keyof typeof summary] !== value))
    throw Error('商品价格或库存摘要不一致');
  return { request_id: body.request_id, url: body.url, product, summary };
}
