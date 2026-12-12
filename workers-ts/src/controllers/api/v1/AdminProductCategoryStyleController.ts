import type { Context, MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyProductDesignInput } from '@/services/admin/AdminLegacyProductDesignInput';
import { AdminProductCategoryStyleService } from '@/services/admin/AdminProductCategoryStyleService';
import { legacyProductCategoryStyleRequestPermission } from '@/services/admin/AdminPermissionService';
import { ProductCategoryStyleRejected, ProductCategoryStyleStaleVersion, readProductCategoryStyleBody } from '@/services/admin/AdminProductCategoryStyleInput';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { isProductCategoryStyleValue } from '../../../../../view/common/productCategoryStyle';
type C = Context<{ Bindings: Env; Variables: AppVariables }>;
const service = (c: C) => new AdminProductCategoryStyleService(c.get('container'));
function privateResponse(c: C) { c.header('Cache-Control', 'private, no-store'); if (new URL(c.req.url).searchParams.size) throw new ValidateException('分类样式接口不接受查询参数'); }
function actor(c: C) { const admin = c.get('adminInfo'); if (!admin) throw new ValidateException('管理员身份不存在'); return { id: admin.id }; }
export async function read(c: C) { privateResponse(c); return jsonOk(c, await service(c).read()); }
export const privateLegacyReadResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  await next();
};

/** Legacy Admin category editor GET returns the style directly, not the save wrapper. */
export async function legacyRead(c: C) {
  const url = new URL(c.req.url);
  if (!legacyProductCategoryStyleRequestPermission(c.req.method, url.pathname) || url.href.includes('?') || url.href.includes('#')) {
    throw new ValidateException('分类样式读取路径或查询参数无效');
  }
  const { value, revision } = await service(c).read();
  // Genuine absence has source defaults; invalid or ambiguous state must not
  // become a successful default. Unknown saved extensions are not editor DTOs.
  if (!isProductCategoryStyleValue(value)) throw new ValidateException('分类样式配置异常');
  c.header('X-Admin-Revision', revision);
  return jsonOk(c, { level: value.level, index: value.index });
}
export async function receipt(c: C) {
  privateResponse(c); try { return jsonOk(c, await service(c).receipt(c.req.param('operationId'), actor(c))); }
  catch (error) { if (error instanceof NotFoundException) return c.json({ status: 404, msg: error.message, data: null }, 404); throw error; }
}
async function modernSave(c: C) {
  privateResponse(c);
  return save(c, await readProductCategoryStyleBody(c.req.raw));
}
export { modernSave as save };

export async function legacySave(c: C) {
  const { operationId, revision, value } = await legacyProductDesignInput(c.req.raw, 'product_category_diy');
  if (!isProductCategoryStyleValue(value) || Object.keys(value).length !== 2)
    throw new ValidateException('须完整提交分类样式');
  return save(c, { operationId, revision, level: value.level, index: value.index });
}

async function save(c: C, input: unknown) {
  try { return jsonOk(c, await service(c).save(input, actor(c)), '分类样式保存成功'); }
  catch (error) {
    // Only these pre-DML decisions carry a proof, after withTx rollback succeeds.
    if (error instanceof ProductCategoryStyleStaleVersion || error instanceof ProductCategoryStyleRejected) {
      const status = error instanceof ProductCategoryStyleStaleVersion ? 409 : 400;
      return c.json({ status, msg: error.message, data: { code: status === 409 ? 'PRODUCT_CATEGORY_STYLE_STALE_VERSION' : 'PRODUCT_CATEGORY_STYLE_REJECTED',
        operation: error.operation, operationId: error.operationId, payloadHash: error.payloadHash } }, status);
    } throw error;
  }
}
