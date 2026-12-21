import { inArray } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import type { ErpBusinessResult, ErpOperationScope } from '@/models/erp';
import { storeProductStockRecord as journal } from '@/models/schema';
import { erpConflict } from './ErpConnectionPolicy';
import type { ErpOperationRow } from './ErpOperationService';
import { erpCanonical, erpSha256 } from './ErpProtocol';

// Only stock operations use these versioned JSON fields. No table or
// public operation DTO changes are needed for the private evidence.
type StockScope = ErpOperationScope & { stockLedgerVersion?: 1 };
type StockResult = ErpBusinessResult & { stockLedger?: { ids: number[]; digest: string } };
type Movement = typeof journal.$inferSelect;
const conflict = () => erpConflict('ERP 库存流水与原始回执不一致');

export function stockLedgerScope(scope: ErpOperationScope, previous?: ErpOperationRow): StockScope {
  const retained: StockScope | null | undefined = previous?.scope;
  if (previous && retained?.stockLedgerVersion === undefined) return scope;
  return { ...scope, stockLedgerVersion: 1 };
}

// Stock, prices and catalogues can all change after commit. Bind only the
// original movement records, in ID order, to this operation and observation.
export function stockLedgerResult(row: ErpOperationRow, records: Movement[]): StockResult {
  const updated = records.length;
  const scope: StockScope | null = row.scope;
  if (scope?.stockLedgerVersion === undefined) return { updated };
  if (scope.stockLedgerVersion !== 1) throw conflict();
  const ordered = [...records].sort((a,b) => a.id - b.id);
  const digest = erpSha256(erpCanonical(['stock-ledger-v1', row.id, row.connectionId,
    row.businessKey, row.requestHash, row.observationHash, row.scope, ordered]));
  return { updated, stockLedger: { ids: ordered.map(record => record.id), digest } };
}

export async function verifyStockLedger(tx: DbClient, row: ErpOperationRow, result: StockResult) {
  const scope: StockScope | null = row.scope;
  if (scope?.stockLedgerVersion === undefined) {
    // Original receipts contain exactly the count. An old movement cannot
    // be attributed reliably from matching quantities or timestamps.
    if (Object.keys(result).length !== 1) throw conflict();
    return;
  }
  const ids = result.stockLedger?.ids;
  if (scope.stockLedgerVersion !== 1 || !Array.isArray(ids) || ids.length !== result.updated ||
      ids.length > 200 || ids.some((id,i) => !Number.isSafeInteger(id) || id < 1 || id > 2147483647 ||
        (i > 0 && id <= ids[i-1]))) throw conflict();
  const records = ids.length ? await tx.select().from(journal).where(inArray(journal.id, ids))
    .orderBy(journal.id).for('share', { noWait:true }) : [];
  if (records.length !== ids.length || erpCanonical(stockLedgerResult(row,records)) !== erpCanonical(result))
    throw conflict();
}
