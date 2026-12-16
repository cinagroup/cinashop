import { eq, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';

/** Only pass an operation summary, never a request body or a rendered form. */
export async function recordLegacyMutation(tx: DbClient, event: {
  adminId: number; path: string; method: string; type: string; page: string; action: string;
}) {
  const entry = { ...event, adminName: '', ip: '', storeId: 0, merchantId: 0, addTime: Math.floor(Date.now() / 1000) };
  const [saved] = await tx.insert(systemLog).values(entry).returning({ id: systemLog.id });
  if (!saved || saved.id < 1) throw Error('管理员操作审计写入失败');
  await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
  const [log] = await tx.select().from(systemLog).where(eq(systemLog.id, saved.id));
  if (!log || (Object.keys(entry) as (keyof typeof entry)[]).some(key => log[key] !== entry[key]))
    throw Error('管理员操作审计回执不完整');
}
