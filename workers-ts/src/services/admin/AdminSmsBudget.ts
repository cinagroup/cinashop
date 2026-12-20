import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { smsRecord } from '@/models/schema';
import { ValidateException } from '@/utils/errors';

const SMS_LOCK_NAMESPACE = 505_606; // Same budget as every other real SMS producer.
function stableInt(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
  return hash | 0;
}
export async function auditIp(value: string): Promise<string> {
  const ip = value.trim().slice(0, 128), parts = ip.split('.');
  if (parts.length === 4 && parts.every(p => /^\d{1,3}$/.test(p) && Number(p) <= 255)) return ip;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip || 'unknown'));
  return 'v6' + [...new Uint8Array(hash)].slice(0, 7).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Insert the audit record in the same transaction before releasing these locks. */
export async function reserveAdminSms(tx: DbClient, number: string, ip: string, assertLive: () => Promise<void>) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${SMS_LOCK_NAMESPACE}, 0)`);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${SMS_LOCK_NAMESPACE}, ${stableInt(`${number}:${ip}`)})`);
  await assertLive();
  const timestamp = Math.floor(Date.now() / 1000), utc8 = timestamp + 8 * 3600, dayStart = utc8 - utc8 % 86400 - 8 * 3600;
  const [byPhone] = await tx.select({ count: sql<number>`count(*)::int` }).from(smsRecord).where(and(eq(smsRecord.phone, number), gte(smsRecord.addTime, dayStart)));
  const [byIp] = await tx.select({ count: sql<number>`count(*)::int` }).from(smsRecord).where(and(eq(smsRecord.addIp, ip), gte(smsRecord.addTime, dayStart)));
  const [latest] = await tx.select({ time: smsRecord.addTime }).from(smsRecord).where(eq(smsRecord.phone, number)).orderBy(desc(smsRecord.id)).limit(1);
  const [recent] = await tx.select({ count: sql<number>`count(*)::int` }).from(smsRecord).where(gte(smsRecord.addTime, timestamp - 60));
  if (Number(byPhone?.count ?? 0) >= 10) throw new ValidateException('该手机号今日验证码次数已达上限');
  if (Number(byIp?.count ?? 0) >= 50) throw new ValidateException('当前网络今日验证码次数已达上限');
  if (Number(recent?.count ?? 0) >= 20) throw new ValidateException('短信服务当前繁忙，请稍后再试');
  if (latest && timestamp - latest.time < 60) throw new ValidateException('验证码发送过于频繁，请稍后再试');
  return timestamp;
}
