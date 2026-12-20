import { and, inArray, like, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { systemLog as log } from '@/models/schema';
import { readRoutineCredentialsInTx } from '@/services/wechat/RoutineRuntimeConfig';
import { HttpApiException, ServiceUnavailableException } from '@/utils/errors';

// Keep the original ledger names and remote goods paths. An unacknowledged
// review, removal or room import fences all operations on each affected item.
export const intent = 'live_review_intent', ack = 'live_review_ack';
export const dispatchTypes = inArray(log.type,[intent,ack]);
export const pending = () => new HttpApiException('直播操作结果待核对，请勿重复操作',409,409);
export const unavailable = () => new ServiceUnavailableException('无法核对小程序直播目录，未发送操作');

export async function liveCredentials(db: DbClient, env: Env & { LIVE_GOODS_REVIEW_APP_ID?: string }) {
  const pair = await readRoutineCredentialsInTx(db,env).catch(() => { throw unavailable(); });
  if (pair.appId !== env.LIVE_GOODS_REVIEW_APP_ID) throw unavailable();
  return pair;
}

export async function outstanding(db: DbClient, prefixes: string[]) {
  if (!prefixes.length) throw pending();
  // Check each request individually. An orphaned or duplicated acknowledgement
  // must never cancel out a different pending operation.
  const rows = await db.select({path:log.path}).from(log)
    .where(and(dispatchTypes,or(...prefixes.map(prefix=>like(log.path,prefix+'%')))))
    .groupBy(log.path)
    .having(sql`count(*) <> 2 or count(*) filter(where ${log.type}=${intent}) <> 1
      or count(distinct ${log.adminId}) <> 1
      or count(distinct ${log.method}) <> 1
      or count(distinct left(${log.action},64)) <> 1
      or not bool_and(case
        when ${log.method} = 'GET' and ${log.type} = ${ack}
          then case when ${log.action} ~ '^[0-9a-f]{64}:[1-9][0-9]{0,9}$'
            then substring(${log.action} from 66)::bigint <= 2147483647 else false end
        else ${log.method} in ('POST','DELETE','GET') and ${log.action} ~ '^[0-9a-f]{64}$'
      end)
      or min(${log.id}) filter(where ${log.type}=${intent}) <> min(${log.id})`)
    .limit(prefixes.length+1);
  return rows.map(row=>row.path);
}
