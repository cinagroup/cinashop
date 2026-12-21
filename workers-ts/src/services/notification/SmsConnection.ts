import { createHmac } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import type { SmsDirectoryEnv } from './OnePassSmsDirectory';

export const connectionType = 'sms_connection';
export type ConnectionEnv = SmsDirectoryEnv & {
  CRMEB_LEGACY_SMS_ACCOUNT?: string;
  CRMEB_LEGACY_SMS_WIRE_TOKEN?: string;
};
export const changed = () => new HttpApiException('短信连接已变化，请重新核对',409,409);

export function binding(env:ConnectionEnv) {
  const legacy = env.CRMEB_LEGACY_SMS_ACCOUNT, modern = env.CRMEB_ONEPASS_SMS_ACCOUNT;
  const account = modern || legacy;
  const hasLegacy = !!(legacy || env.CRMEB_LEGACY_SMS_WIRE_TOKEN);
  const hasModern = !!(modern || env.CRMEB_ONEPASS_SMS_ACCESS_KEY || env.CRMEB_ONEPASS_SMS_SECRET_KEY);
  if (!env.APP_KEY || !account || (hasLegacy && legacy !== account) || (hasModern && modern !== account))
    throw new ServiceUnavailableException('请核对独立短信账号配置');
  const digest = (data:unknown) => createHmac('sha256',env.APP_KEY).update('cinashop.sms.connection.v1\0')
    .update(JSON.stringify([legacy,modern,env.CRMEB_ONEPASS_SMS_ACCESS_KEY,data])).digest('hex');
  return { account, hasLegacy, hasModern, digest };
}

// No marker is the original Worker-secret configuration. A logout is global
// to the platform SMS administration account and survives restarts and rotation.
// The legacy archive operation only removes type=admin rows with blank action.
export async function connection(db:DbClient, env:ConnectionEnv) {
  const [last] = await db.select().from(systemLog).where(eq(systemLog.type,connectionType))
    .orderBy(desc(systemLog.id)).limit(1);
  if (!last) return {revision:0,connected:true};
  if (last.storeId || last.merchantId || last.adminId<=0 || last.id<=0 ||
    !/^\/sms\/connection\/[a-f0-9-]{36}$/u.test(last.path)) throw changed();
  if (last.method==='GET' && last.action==='logout') return {revision:last.id,connected:false};
  if (last.method!=='POST' || !/^login:[a-f0-9]{64}:[a-f0-9]{64}$/u.test(last.action)) throw changed();
  const expected = binding(env).digest(['login',last.path,last.adminId]);
  return {revision:last.id,connected:last.action.startsWith('login:'+expected+':')};
}

// Bind every authority recheck to one connection generation. An intervening
// logout followed by login must also invalidate a response already in flight.
export function smsSession(env:ConnectionEnv) {
  let generation:number|undefined;
  return async (db:DbClient, allowOffline=false) => {
    const state = await connection(db,env);
    if (generation!==undefined && generation!==state.revision) throw changed();
    generation = state.revision;
    if (!state.connected && !allowOffline) throw new HttpApiException('短信账号已退出，请先登录',412,412);
    return state.connected;
  };
}
