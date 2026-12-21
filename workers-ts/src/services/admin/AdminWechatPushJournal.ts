import { and, desc, eq, like, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { HttpApiException } from '@/utils/errors';
import { recordLegacyMutation } from './AdminLegacyMutationLog';

export const pushConflict = () => new HttpApiException('推送状态已变化，请先核对原请求回执', 409, 409);
const type = 'wechat_news_push';
type State = 'pending' | 'accepted' | 'rejected' | 'unknown';
const pattern = /^([a-f0-9]{64}):(pending|accepted|rejected|unknown):(\d{1,2}):([1-9]\d?|100):([a-f0-9]{64})$/u;

// A batch has one immutable plan and at most one unresolved submission.
// The idempotency key addresses receipts independently of later content edits.
export function pushJournal(adminId: number, requestId: string) {
  const path = '/wechat/news/push/' + requestId;
  async function read(db: DbClient, digest?: string) {
    const rows = await db.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, path)))
      .orderBy(systemLog.id).limit(201);
    if (!rows.length) return null;
    const first = pattern.exec(rows[0].action);
    if (!first || (digest && first[5] !== digest)) throw pushConflict();
    const total = Number(first[4]);
    let accepted = 0, state = '', target = '';
    const targets = new Set<string>();
    for (const row of rows) {
      const fields = pattern.exec(row.action);
      if (!fields || row.adminId !== adminId || row.method !== 'POST' || row.merchantId || row.storeId ||
          fields[4] !== first[4] || fields[5] !== first[5] || fields[3] !== String(accepted) || accepted >= total) throw pushConflict();
      if (state === 'pending') {
        if (fields[1] !== target || fields[2] === 'pending') throw pushConflict();
        if (fields[2] === 'accepted') accepted++;
      } else {
        if ((state && state !== 'accepted') || fields[2] !== 'pending' || targets.has(fields[1])) throw pushConflict();
        target = fields[1];
        targets.add(target);
      }
      state = fields[2];
    }
    return { target, receipt: { request_id: requestId, total, accepted, state } };
  }
  async function write(db: DbClient, target: string, index: number, total: number, digest: string, state: State) {
    await db.execute(sql`LOCK TABLE ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const prior = await read(db, digest);
    if ((prior?.receipt.accepted ?? 0) !== index) throw pushConflict();
    // Serialize across operators and fresh UUIDs for the same article and follower.
    const [latest] = await db.select().from(systemLog).where(and(eq(systemLog.type, type),
      like(systemLog.action, target + ':%'))).orderBy(desc(systemLog.id)).limit(1);
    const suffix = ':' + index + ':' + total + ':' + digest;
    if (state === 'pending') {
      if (prior && prior.receipt.state !== 'accepted') throw pushConflict();
      if (latest) {
        const last = pattern.exec(latest.action)?.[2];
        if (last !== 'rejected' && !(last === 'accepted' && Math.floor(Date.now() / 1000) - latest.addTime >= 86400))
          throw pushConflict();
      }
    } else if (prior?.target !== target || prior.receipt.state !== 'pending' || latest?.path !== path ||
        latest.action !== target + ':pending' + suffix) throw pushConflict();
    await recordLegacyMutation(db, { adminId, method: 'POST', type, path,
      action: target + ':' + state + suffix, page: '公众号图文首篇推送' });
    const saved = await read(db, digest);
    if (saved?.receipt.state !== state) throw pushConflict();
    return saved.receipt;
  }
  return { read, write };
}
