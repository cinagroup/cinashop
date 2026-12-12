import { categoryStyleNumbersExact } from '@/services/content/ProductCategoryStyleReadService';
import { ValidateException } from '@/utils/errors';
import { readBoundedUtf8Text } from '@/utils/request-body';
import { parseLevelActivationJson } from './AdminLevelActivationInput';

/** Both old editors send just one wrapper. Preserve the raw number spelling
 * until exactness is checked so rounded fractions cannot select a valid style. */
export async function legacyProductDesignInput(request: Request, wrapper: 'product_detail_diy' | 'product_category_diy') {
  if (/[?#]/u.test(request.url)) throw new ValidateException('商品设计保存不接受查询参数');
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(request.headers.get('content-type') ?? '')
    || request.headers.has('content-encoding')) throw new ValidateException('请提交 UTF-8 JSON');
  const text = await readBoundedUtf8Text(request, wrapper === 'product_detail_diy' ? 8192 : 4096);
  let input: unknown;
  try { input = parseLevelActivationJson(text); }
  catch { throw new ValidateException('商品设计 JSON 无效或字段重复'); }
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1
    || !Object.hasOwn(input, wrapper) || !categoryStyleNumbersExact(text)) throw new ValidateException('商品设计提交字段无效');
  return {
    operationId: request.headers.get('X-Admin-Operation-Id'), revision: request.headers.get('X-Admin-Revision'),
    value: (input as Record<string, unknown>)[wrapper],
  };
}
