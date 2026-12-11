import { and, desc, eq, sql } from 'drizzle-orm';
import { withTx, type Container } from '@/lib/di';
import { shippingTemplates, storeProduct } from '@/models/schema';
import { ServiceUnavailableException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline, authorizeAdminLegacyProductRead } from './AdminLegacyProductReadAuthority';

// Match the existing Admin product editor's complete shipping-template collection budget.
const TEMPLATE_CAPACITY = 10_000;

export class AdminProductShippingTemplateOptionsService {
  constructor(private readonly container: Container) {}

  async list(productId: number, actor: AdminAuthorityActor) {
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
      await tx.execute(sql`SET LOCAL lock_timeout='2s'`);
      await tx.execute(sql`SET LOCAL idle_in_transaction_session_timeout='5s'`);
      await authorizeAdminLegacyProductRead(tx, actor);

      const [product] = productId
        ? await tx.select({ type: storeProduct.type, relationId: storeProduct.relationId })
          .from(storeProduct).where(eq(storeProduct.id, productId)).limit(1)
        : [];
      const templates = await tx.select({ id: shippingTemplates.id, name: shippingTemplates.name })
        .from(shippingTemplates).where(and(
          eq(shippingTemplates.ownerType, product?.type ?? 0),
          eq(shippingTemplates.relationId, product?.relationId ?? 0),
        ))
        .orderBy(desc(shippingTemplates.sort), desc(shippingTemplates.id))
        .limit(TEMPLATE_CAPACITY + 1);
      if (templates.length > TEMPLATE_CAPACITY) {
        throw new ServiceUnavailableException('商品运费模板完整集合超过10000项容量');
      }

      await assertAdminLegacyProductReadDeadline(tx, actor);
      return templates;
    });
  }
}
