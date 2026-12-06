import { and, eq, sql } from "drizzle-orm";
import { withTx, type Container } from "@/lib/di";
import { storeBargain } from "@/models/schema";
import { NotFoundException, ValidateException } from "@/utils/errors";
import { canonicalDefinitionId } from "./AdminLegacyCombinationBargainReadInput";

/** Same stored definition columns as the existing bargain list, deliberately
 * enumerated: no participation, order, customer or supplier-override reads. */
const columns = {
  id: storeBargain.id, type: storeBargain.type, productId: storeBargain.productId,
  productType: storeBargain.productType, relationId: storeBargain.relationId,
  storeName: storeBargain.storeName, image: storeBargain.image, title: storeBargain.title,
  unitName: storeBargain.unitName, images: storeBargain.images, minPrice: storeBargain.minPrice,
  price: storeBargain.price, quota: storeBargain.quota, quotaShow: storeBargain.quotaShow,
  stock: storeBargain.stock, sales: storeBargain.sales, people: storeBargain.people, num: storeBargain.num,
  bargainMaxPrice: storeBargain.bargainMaxPrice, bargainMinPrice: storeBargain.bargainMinPrice,
  bargainNum: storeBargain.bargainNum, giveIntegral: storeBargain.giveIntegral,
  info: storeBargain.info, cost: storeBargain.cost, isHot: storeBargain.isHot, isDel: storeBargain.isDel,
  isPostage: storeBargain.isPostage, postage: storeBargain.postage, rule: storeBargain.rule,
  look: storeBargain.look, share: storeBargain.share, tempId: storeBargain.tempId,
  weight: storeBargain.weight, volume: storeBargain.volume, isSupportRefund: storeBargain.isSupportRefund,
  deliveryType: storeBargain.deliveryType, freight: storeBargain.freight, customForm: storeBargain.customForm,
  systemFormId: storeBargain.systemFormId, storeLabelId: storeBargain.storeLabelId, ensureId: storeBargain.ensureId,
  specs: storeBargain.specs, startTime: storeBargain.startTime, stopTime: storeBargain.stopTime,
  status: storeBargain.status, sort: storeBargain.sort, addTime: storeBargain.addTime,
};

/** Exact one-row projection of the current admin list, not a legacy edit
 * form and not a separate source-product/SKU graph or operational history. */
export class AdminBargainDefinitionReadService {
  constructor(private readonly container: Container) {}

  async detail(value: unknown): Promise<typeof storeBargain.$inferSelect> {
    if (!canonicalDefinitionId(value)) throw new ValidateException("砍价活动ID无效");
    return withTx(this.container, async db => {
      await db.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await db.execute(sql`SELECT set_config('statement_timeout',
        LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text || 'ms',true)`);
      const [row] = await db.select(columns).from(storeBargain)
        .where(and(eq(storeBargain.id, Number(value)), eq(storeBargain.isDel, 0))).limit(1);
      if (!row) throw new NotFoundException("砍价活动不存在");
      return row;
    });
  }
}
