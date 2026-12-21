import { createHmac } from 'node:crypto';
import type { Env } from '@/env';
import { ServiceUnavailableException } from '@/utils/errors';

type OriginEnv = Pick<Env, 'APP_KEY' | 'CONFIG_KV'>;
const unavailable = () => new ServiceUnavailableException('无法核验回复二维码所属公众号');

export function replyCodeOrigin(env: OriginEnv, appId: string, id: number, ticket: string) {
  if (!env.APP_KEY || !appId || !ticket) throw unavailable();
  const sign = (purpose: string) => createHmac('sha256', env.APP_KEY)
    .update(JSON.stringify(['official-reply-origin/v1', purpose, appId, id, ticket])).digest('hex');
  return { key: 'official-reply-origin:' + sign('key'), value: sign('issued') };
}

// This attests provider issuance, not SQL publication. An orphaned receipt cannot
// select a row or override the live account, reply, ticket, or permission.
export async function verifyOrRecordReplyOrigin(env: OriginEnv, origin: ReturnType<typeof replyCodeOrigin>,
  operation: 'record' | 'verify') {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const io = operation === 'record'
      ? env.CONFIG_KV.put(origin.key, origin.value).then(() => true)
      : env.CONFIG_KV.get(origin.key).then(value => value === origin.value);
    if (!await Promise.race([io, new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 2000); })]))
      throw unavailable();
  } catch { throw unavailable(); }
  finally { clearTimeout(timer); }
}
