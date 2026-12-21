import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { storeService as staff, user } from '@/models/schema';
import { ValidateException } from '@/utils/errors';
import { activeDirectoryStaff } from '@/services/admin/AdminLegacyServiceDirectory';
import { kefuWorkBenchOrigin } from './KefuWorkBenchEntry';

type EntryEnv = Pick<Env, 'PUBLIC_KEFU_ORIGIN' | 'KEFU_AUTH_ALLOWED_ORIGINS' | 'ALLOWED_ORIGINS' | 'APP_KEY'>;
const lifetime = 120;
const now = () => Math.floor(Date.now() / 1000);

// A target only narrows an ordinary password login. It is never a session
// credential, OAuth state, or proof of the customer's or operator's identity.
export async function kefuLoginTarget(db: DbClient, env: EntryEnv, id: number, deadline: number,
  authenticated?: typeof staff.$inferSelect) {
  const origin = kefuWorkBenchOrigin(env);
  if (!origin || !env.APP_KEY || deadline <= now() || deadline > now() + lifetime) return null;
  const [row] = await db.select({ uid: staff.uid, version: sql<string>`${staff}.xmin::text`,
    owner: sql<string>`${user}.xmin::text` }).from(staff).innerJoin(user, eq(staff.uid, user.uid))
    .where(and(activeDirectoryStaff, eq(staff.id, id),
      sql`btrim(${staff.account})<>'' and ${staff.password}<>'' and not exists
        (select from store_service other where other.account=${staff.account} and other.id<>${staff.id} and other.is_del=0)`,
      authenticated ? and(eq(staff.uid, authenticated.uid), eq(staff.password, authenticated.password),
        eq(staff.account, authenticated.account)) : undefined));
  if (!row || deadline <= now()) return null;
  const digest = createHmac('sha256', env.APP_KEY)
    .update(JSON.stringify(['platform-service-login-target-v1',origin,id,deadline,row.uid,row.version,row.owner])).digest('hex');
  return { origin, service_id: id, expires_at: deadline, target: [id,deadline,digest].join('.') };
}

export async function verifyKefuLoginTarget(db: DbClient, env: EntryEnv, input: Record<string, unknown>,
  authenticated: typeof staff.$inferSelect) {
  const invalid = () => new ValidateException('请重新选择客服并使用对应账号登录');
  const raw = input.service_target;
  if (Object.keys(input).length !== 3 || typeof raw !== 'string' || !/^[1-9]\d{0,9}\.[1-9]\d{9}\.[0-9a-f]{64}$/u.test(raw))
    throw invalid();
  const [id, deadline] = raw.split('.');
  if (Number(id) !== authenticated.id) throw invalid();
  const expected = await kefuLoginTarget(db, env, authenticated.id, Number(deadline), authenticated);
  if (!expected || !timingSafeEqual(Buffer.from(expected.target),Buffer.from(raw))) throw invalid();
}
