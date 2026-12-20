import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';

export async function shelfTimerInstalled(tx: DbClient) {
  const [row] = await tx.execute(sql`SELECT to_regnamespace('cinashop_shelf_timer') IS NOT NULL AS installed`);
  if (typeof row?.installed !== 'boolean') throw Error('Product timer installation check failed');
  return row.installed;
}

// Scans may enqueue after a pause. Product writers take a transaction-scoped
// shared lock and recheck the binding, so such work cannot change a product.
// The exclusive lock in set_open_v1 serializes activation with live writers.
export async function permitsShelfRun(tx: DbClient, scheduledAt: number, writing = false) {
  if (!await shelfTimerInstalled(tx)) return true;
  if (writing) {
    const [lock] = await tx.execute(sql`SELECT current_setting('transaction_isolation')='read committed'
      AND pg_try_advisory_xact_lock_shared(784109,1) AS held`);
    if (lock?.held !== true) throw Error('Product timer busy');
  }
  const [policy] = await tx.execute(sql`SELECT b.timer IS NULL AS independent,
    b.changed_ms, b.timer->>'cycle' AS cycle, b.timer->>'is_open' AS enabled,
    (SELECT count(*)=1 AND bool_and(to_jsonb(t)=b.timer AND t.mark='auto_show' AND t.type=1
      AND t.cycle ~ '^([1-9]|[1-5][0-9])$' AND t.is_open IN (0,1)) FROM ONLY public.system_timer t
      WHERE t.is_del=0 AND (lower(btrim(t.mark))='auto_show' OR btrim(t.name)=btrim(b.timer->>'name'))) AS exact
    FROM ONLY cinashop_shelf_timer.binding b WHERE b.singleton`);
  if (policy?.independent===true && Number(policy.changed_ms)===0) return true;
  const changed=Number(policy?.changed_ms);
  if (policy?.exact!==true || !Number.isSafeInteger(changed) || changed<1)
    throw Error('Product timer binding inconsistent');
  // Every stage evaluates the original scheduled minute. Retrying a page
  // or a product later must not move it to a different schedule slot.
  const elapsed=Math.floor(scheduledAt/60000)-Math.floor(changed/60000);
  return policy.enabled==='1' && scheduledAt>changed && (policy.cycle==='1' || (elapsed>0 && elapsed%Number(policy.cycle)===0));
}
