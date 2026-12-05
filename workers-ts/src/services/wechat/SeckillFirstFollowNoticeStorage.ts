import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';

export const firstFollowTable = sql`public.seckill_qr_first_follow_notice_v1`;

/** Older installations already handle product news and inviter awards. Only
 * confirmed absence of the 0208 table selects that pre-migration behavior. */
export async function firstFollowNoticeInstalled(tx: DbClient): Promise<boolean> {
  const rows = await tx.execute<{ installed: boolean | null }>(sql`SELECT (
    SELECT c.relkind='r' AND c.relpersistence='p' AND NOT c.relispartition
      AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)
    FROM pg_catalog.pg_class c WHERE c.oid=pg_catalog.to_regclass('public.seckill_qr_first_follow_notice_v1')
  ) AS installed`);
  if (rows.length === 1 && rows[0].installed === null) return false;
  if (rows.length === 1 && rows[0].installed === true) return true;
  throw new Error('seckill_first_follow_storage_unavailable');
}
