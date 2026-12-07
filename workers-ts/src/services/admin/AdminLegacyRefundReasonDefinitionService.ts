import { and, desc, eq, sql } from "drizzle-orm";
import { withTx, type Container } from "@/lib/di";
import { systemConfig } from "@/models/schema/system";
import { normalizeConfigScalar } from "@/utils/config";
import { ValidateException } from "@/utils/errors";

const PATH = "/adminapi/refund/reason";
// Existing AdminCommerceSettingsService author limits. Do not silently clip
// legacy values to the supplier picker's distinct legacy truncation bounds.
const MAX_VALUE = 5000, MAX_LINES = 100, MAX_REASON = 200;

export function assertLegacyRefundReasonDefinitionRequest(url: URL): void {
  if (url.pathname !== PATH || url.href.includes("?") || url.hash) {
    throw new ValidateException("退货理由读取路径或查询参数无效");
  }
}

export function parseLegacyRefundReasonDefinitions(value: string): string[] {
  if (typeof value !== "string" || value.length > MAX_VALUE) {
    throw new ValidateException("退货理由配置超出读取范围");
  }
  const normalized = normalizeConfigScalar(value).replaceAll("\r\n", "\n");
  // H5 splits LF/CRLF while the supplier reader also splits lone CR. That
  // legacy ambiguity is outside the current writer domain; do not guess.
  if (normalized.includes("\r") || normalized.length > MAX_VALUE) {
    throw new ValidateException("退货理由配置格式异常");
  }
  const lines = normalized.split("\n");
  if (lines.length > MAX_LINES || lines.some(line => line.trim().length > MAX_REASON)) {
    throw new ValidateException("退货理由配置超出读取范围，不能截断");
  }
  return lines.map(line => line.trim()).filter(Boolean);
}

/** Fresh definition-only read of the fixed platform reason configuration.
 * Mirrors the existing SystemConfigDao winner, but never reads or writes KV,
 * other configuration keys, actual refunds, orders, customers or providers. */
export class AdminLegacyRefundReasonDefinitionService {
  constructor(private readonly container: Container) {}

  reasons(): Promise<string[]> {
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SELECT
        set_config('statement_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true),
        set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
        set_config('idle_in_transaction_session_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text||'ms',true)`);
      const rows = await tx.select({ value: systemConfig.value }).from(systemConfig)
        .where(and(eq(systemConfig.isStore, 0), eq(systemConfig.menuName, "stor_reason")))
        .orderBy(desc(systemConfig.sort), desc(systemConfig.id)).limit(1);
      if (rows.length > 1) throw new ValidateException("退货理由配置存在歧义");
      return parseLegacyRefundReasonDefinitions(rows.length ? rows[0].value : "");
    });
  }
}
