import { and, eq, sql } from "drizzle-orm";
import { withTx, type Container } from "@/lib/di";
import { storeIntegral } from "@/models/schema";
import { NotFoundException } from "@/utils/errors";
import { integralDefinitionId } from "./AdminLegacyIntegralCouponDefinitionInput";

/** The definition directory's current, unmodified store_integral row, scoped
 * to one positive int32 ID and never to an account, order or points ledger. */
export async function readAdminIntegralDefinition(container: Container, id: number) {
  const definitionId = integralDefinitionId(String(id));
  return withTx(container, async db => {
    await db.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await db.execute(sql`SELECT set_config('statement_timeout',
      LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text || 'ms',true)`);
    const [row] = await db.select().from(storeIntegral)
      .where(and(eq(storeIntegral.id, definitionId), eq(storeIntegral.isDel, 0))).limit(1);
    if (!row) throw new NotFoundException("积分商品定义不存在");
    return row;
  });
}
