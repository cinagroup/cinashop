import { and, eq } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { type systemDise, systemLog } from '@/models/schema';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertReferences, readOrdinaryPage } from './AdminDiyLayout';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { lockDiseCatalogForMutation, themeDeadlines, themeHash } from '@/services/content/ThemeReadService';
import { HttpApiException } from '@/utils/errors';

type Row = typeof systemDise.$inferSelect;
const conflict = () => new HttpApiException('页面或操作请求已变化，请重新核对', 409, 409);

// Serialize the version check and replay lookup with all other layout changes.
// A receipt is bound to the actor, original command and full committed row.
export function mutateDiyLayout<T extends { key: string }>(container: Container, actor: AdminAuthorityActor, options: {
  command: T; grant: string; prefix: string;
  audit: { type: string; method: string; page: string };
  platform: (live: AdminAuthorityLiveActor) => void;
  persist: (tx: DbClient) => Promise<Row>;
  references: (row: Row) => string | undefined;
}) {
  const { command, grant, prefix, audit, platform, persist, references } = options;
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    platform(live);
    await themeDeadlines(tx);
    await lockDiseCatalogForMutation(tx);
    const path = prefix + command.key;
    const receipts = () => tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.type, audit.type), eq(systemLog.path, path))).limit(2);
    const fingerprint = await themeHash([audit.type, actor, command]);
    const action = async (row: Row) => row.id + ':' + await themeHash([fingerprint, row]);
    const prior = await receipts();
    const replayed = prior.length !== 0;
    let id: number;
    if (replayed) {
      const target = /^([1-9]\d{0,9}):[a-f0-9]{64}$/u.exec(prior[0].action);
      if (!target || prior.length !== 1 || Number(target[1]) > 2147483647) throw conflict();
      id = Number(target[1]);
    } else {
      const written = await persist(tx);
      id = written.id;
      await recordLegacyMutation(tx, { ...audit, adminId: actor.id, path, action: await action(written) });
    }
    const row = await readOrdinaryPage(tx, id), logs = await receipts();
    if (!row || logs.length !== 1 || logs[0].action !== await action(row) || logs[0].method !== audit.method
      || logs[0].page !== audit.page || logs[0].merchantId || logs[0].storeId || logs[0].ip || logs[0].adminName) throw conflict();
    await assertReferences(tx, id, references(row));
    platform(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, version: row.version, update_time: row.updateTime, request_id: command.key, replayed };
  });
}
