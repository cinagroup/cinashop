import { sql } from "drizzle-orm";
import { withTx, type Container } from "@/lib/di";
import { readCheckoutPickupEnabled } from "@/services/order/CheckoutPickupPolicy";
import { ValidateException } from "@/utils/errors";

const PATH = "/adminapi/diy/get_store_status";

export function assertLegacyPickupFeatureGateRequest(url: URL): void {
  if (url.pathname !== PATH || url.href.includes("?") || url.hash) {
    throw new ValidateException("自提开关读取路径或查询参数无效");
  }
}

export type PickupFeatureGate = { store_status: 0 | 1 };

/** Definition-only compatibility. Use precisely the existing public fixed
 * platform flag reader, never the pickup-location or checkout policy. */
export class AdminLegacyPickupFeatureGateService {
  constructor(private readonly container: Container) {}

  status(): Promise<PickupFeatureGate> {
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SELECT
        set_config('statement_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true),
        set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
        set_config('idle_in_transaction_session_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text||'ms',true)`);
      return { store_status: await readCheckoutPickupEnabled(tx) ? 1 : 0 };
    });
  }
}
