import type { Context, MiddlewareHandler } from 'hono';
import type { AppVariables,Env } from '@/env';
import { legacyProductDesignInput } from '@/services/admin/AdminLegacyProductDesignInput';
import { AdminProductDetailDesignService } from '@/services/admin/AdminProductDetailDesignService';
import { legacyProductDetailDesignRequestPermission } from '@/services/admin/AdminPermissionService';
import { ProductDetailDesignRejected,ProductDetailDesignStaleVersion,readProductDetailDesignBody } from '@/services/admin/AdminProductDetailDesignInput';
import { NotFoundException,ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { isProductDetailDesignValue } from '../../../../../view/common/productDetailDesign';
type C=Context<{Bindings:Env;Variables:AppVariables}>;
const service=(c:C)=>new AdminProductDetailDesignService(c.get('container'));
function privateResponse(c:C){c.header('Cache-Control','private, no-store');if(new URL(c.req.url).searchParams.size)throw new ValidateException('商品详情设计接口不接受查询参数');}
function actor(c:C){const admin=c.get('adminInfo');if(!admin)throw new ValidateException('管理员身份不存在');return {id:admin.id};}
export async function read(c:C){privateResponse(c);return jsonOk(c,await service(c).read());}
export const privateLegacyReadResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  await next();
};

/** Old Admin editor GET, distinct from the public v2 design projection. */
export async function legacyRead(c: C) {
  const url = new URL(c.req.url);
  if (!legacyProductDetailDesignRequestPermission(c.req.method, url.pathname) || url.href.includes('?') || url.href.includes('#')) {
    throw new ValidateException('商品详情设计读取路径或查询参数无效');
  }
  const snapshot = await service(c).read();
  // Absence has the real legacy defaults. Corrupt/ambiguous state has no
  // valid value and must not masquerade as those defaults to an old editor.
  if (!isProductDetailDesignValue(snapshot.value)) throw new ValidateException('商品详情设计配置异常');
  c.header('X-Admin-Revision', snapshot.revision);
  return jsonOk(c, { product_detail_diy: snapshot.value });
}
export async function receipt(c:C){privateResponse(c);try{return jsonOk(c,await service(c).receipt(c.req.param('operationId'),actor(c)));}catch(error){if(error instanceof NotFoundException)return c.json({status:404,msg:error.message,data:null},404);throw error;}}
async function modernSave(c: C) {
  privateResponse(c);
  return save(c, await readProductDetailDesignBody(c.req.raw));
}
export { modernSave as save };

export async function legacySave(c: C) {
  return save(c, await legacyProductDesignInput(c.req.raw, 'product_detail_diy'));
}

async function save(c: C, input: unknown) {
  try { return jsonOk(c, await service(c).save(input, actor(c)), '商品详情设计保存成功'); }
  catch (error) {
    if (error instanceof ProductDetailDesignStaleVersion || error instanceof ProductDetailDesignRejected) {
      const status = error instanceof ProductDetailDesignStaleVersion ? 409 : 400;
      return c.json({ status, msg: error.message, data: {
        code: status === 409 ? 'PRODUCT_DETAIL_DESIGN_STALE_VERSION' : 'PRODUCT_DETAIL_DESIGN_REJECTED',
        operation:error.operation, operationId:error.operationId, payloadHash:error.payloadHash
      } }, status);
    }
    throw error;
  }
}
