import { createHmac } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { HttpApiException } from '@/utils/errors';

export const setupType = 'onepass_dump_setup';
export const activationType = 'onepass_open';
export function targetDigest(key: string, account: string, name: 'query' | 'copy') {
  return createHmac('sha256', key).update('cinashop.onepass.open.v1\0')
    .update(JSON.stringify([account, name])).digest('hex');
}

// Both old actions use expr/open. Check the other journal under the same
// system_log write lock before either action can claim another remote write.
export async function checkOtherActivation(tx: DbClient, key: string, account: string, operation: 'query' | 'dump') {
  const target = targetDigest(key,account,'query');
  const [event] = await tx.select({action:systemLog.action}).from(systemLog).where(operation === 'query'
    ? eq(systemLog.type,setupType)
    : and(eq(systemLog.type,activationType),inArray(systemLog.action,['intent:'+target,'verified:'+target])))
    .orderBy(desc(systemLog.id)).limit(1);
  if (event?.action.startsWith('intent:'))
    throw new HttpApiException('存在未核对的物流服务开通操作，请先核对原记录',409,409);
}
