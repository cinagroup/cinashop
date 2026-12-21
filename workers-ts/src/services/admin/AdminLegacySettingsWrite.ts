import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig as config, systemLog } from '@/models/schema';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';

type Snapshot<K extends string> = {
  scope: { version: string };
  rows: { id: number; name: string; value: string; version: string; fixed: string }[];
  revision: string;
  values: Record<K, string | number>;
};

// Callers supply a fixed tab and allowlist, never a client-selected key or table.
// Keep both settings forms on the same commit, replay and cache protocol.
export async function saveLegacySettings<K extends string>(container: Container, actor: AdminAuthorityActor, env: Env,
  input: { revision: string; requestId: string; values: Record<K, string | number> },
  policy: {
    tabId: 11 | 77; type: 'integral_settings' | 'brokerage_rates'; grant: string; page: string; action: string;
    keys: readonly K[]; authorize: (live: AdminAuthorityLiveActor) => void; conflict: () => Error;
    source: (tx: DbClient, actor: AdminAuthorityActor, key: string, lock: boolean) => Promise<Snapshot<K>>;
    check?: (tx: DbClient, previous: Record<K, string | number>) => Promise<void>;
  }) {
  const { revision, requestId, values } = input;
  const { type, grant, page, action, keys, authorize, conflict, source, tabId } = policy;
  const path = '/' + action + '/request/' + requestId;
  const payload = createHmac('sha256', env.APP_KEY)
    .update(JSON.stringify([type, actor.id, requestId, revision, values])).digest('hex');
  const result = await withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    // The checkout reads by global key, including hidden or differently sorted duplicates.
    await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const receipt = async () => {
      const rows = await tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id), eq(systemLog.type, type),
        eq(systemLog.path, path))).limit(2);
      if (!rows.length) return;
      const [row] = rows;
      const match = /^v1:([a-f0-9]{64}):([a-f0-9]{64})$/u.exec(row.action);
      if (rows.length !== 1 || !match || match[1] !== payload || row.method !== 'POST' || row.page !== page
        || row.storeId || row.merchantId) throw conflict();
      return match[2];
    };
    const prior = await receipt();
    if (prior) {
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { revision: prior, replayed: true };
    }
    const before = await source(tx, actor, env.APP_KEY, true);
    if (before.revision !== revision) throw conflict();
    if (before.rows.length !== keys.length || !keys.every(key => before.rows.some(row => row.name === key)))
      throw conflict();
    await policy.check?.(tx, before.values);
    const expected = before.rows.map(row => {
      const field = row.name as typeof keys[number];
      return values[field] === before.values[field] ? row : { ...row, value: JSON.stringify(values[field]) };
    });
    for (const [index, row] of expected.entries()) {
      if (row === before.rows[index]) continue;
      const changed = await tx.update(config).set({ value: row.value }).where(and(eq(config.id, row.id), eq(config.isStore, 0),
        eq(config.menuName, row.name), eq(config.configTabId, tabId), eq(config.status, 1))).returning({ id: config.id });
      if (changed.length !== 1 || changed[0].id !== row.id) throw conflict();
    }
    const after = await source(tx, actor, env.APP_KEY, true);
    if (before.scope.version !== after.scope.version || JSON.stringify(after.values) !== JSON.stringify(values)
      || expected.some((row, i) => row.id !== after.rows[i].id || row.fixed !== after.rows[i].fixed || row.value !== after.rows[i].value
        || (row === before.rows[i] && row.version !== after.rows[i].version))) throw conflict();
    await recordLegacyMutation(tx, { adminId: actor.id, path, type, page, method: 'POST', action: `v1:${payload}:${after.revision}` });
    if (await receipt() !== after.revision || (await source(tx, actor, env.APP_KEY, true)).revision !== after.revision) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { revision: after.revision, replayed: false };
  });
  // Only delete after commit. A retry with the same request id can finish a failed invalidation.
  const cache = await Promise.allSettled(keys.map(name => Promise.resolve().then(() => env.CONFIG_KV.delete('cfg_' + name))));
  return { ...result, request_id: requestId, committed: true,
    cache_status: cache.every(entry => entry.status === 'fulfilled') ? 'cleared' : 'pending' };
}
