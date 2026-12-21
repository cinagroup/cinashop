import { createHmac } from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig as config, systemLog, wechatCard as card } from '@/models/schema';
import { readOfficialAccountCredentialsInTx } from '@/services/wechat/OfficialAccountRuntimeConfig';
import { CardChannelRefused, publishMemberCard, validCardId } from '@/services/wechat/OfficialMemberCardProvider';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { withAdminAuthorityWriteTx, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import type { Bonus, WechatCardForm } from './AdminWechatCardForm';

export type CardEnv = Env & {
  /** Operator attests the unupgraded official-account channel and exact operation.
   * <appid>:create or <appid>:update:<card_id>. Absent disables remote writes. */
  WECHAT_LEGACY_CARD_AUTHORITY?: string;
};

const grant = 'wechat_member_card.manage', type = 'wechat_card_save';
const rejected = () => new ServiceUnavailableException('公众号拒绝会员卡操作，请核对渠道权限后重新确认');
const conflict = () => new HttpApiException('公众号会员卡或提交状态已变化，请核对原请求及微信记录', 409, 409);
const active = and(eq(card.cardType, 'member_card'), eq(card.isDel, 0), eq(card.status, 1));

async function snapshot(tx: DbClient, env: CardEnv, form: WechatCardForm) {
  const records = await tx.select({ id: card.id, cardId: card.cardId, brand: card.brandName,
    version: sql<string>`xmin::text` }).from(card).where(active).limit(2);
  const current = records[0];
  if (records.length > 1 || (current && (current.id < 1 || !validCardId(current.cardId) ||
      current.brand !== form.row.brandName))) throw conflict();
  if (current) await uniqueId(tx, current.cardId, current.id);
  const keys = ['wechat_appid','wechat_appsecret'];
  if (!current) keys.push('order_give_integral','integral_max_num','integral_ratio');
  const rows = await tx.select({ name: config.menuName, value: config.value, version: sql<string>`xmin::text` })
    .from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, keys))).orderBy(config.id).limit(keys.length + 1);
  if (rows.length !== keys.length || new Set(rows.map(row => row.name)).size !== keys.length) throw conflict();
  const credentials = await readOfficialAccountCredentialsInTx(tx, env);
  const pin = current ? 'update:' + current.cardId : 'create';
  if (env.WECHAT_LEGACY_CARD_AUTHORITY !== credentials.appId + ':' + pin ||
      !/^wx[a-zA-Z0-9]{16}$/u.test(credentials.appId)) throw conflict();
  function bonus(): Bonus {
    const value = (name: string) => normalizeConfigScalar(rows.find(row => row.name === name)?.value);
    const integer = (key: string) => {
      const raw = value(key);
      if (!/^(0|[1-9]\d{0,9})$/u.test(raw) || Number(raw) > 2147483647) throw conflict();
      return Number(raw);
    };
    const ratio = value('integral_ratio');
    if (!/^(0|[1-9]\d{0,3})(\.\d{1,6})?$/u.test(ratio)) throw conflict();
    const [whole, fraction = ''] = ratio.split('.');
    return { increase_bonus: integer('order_give_integral'), max_increase_bonus: integer('integral_max_num'),
      reduce_money: Number(whole) * 100 + Number((fraction + '00').slice(0, 2)) };
  }
  const target = current ? { cardId: current.cardId, bonus: null } : { cardId: '' as const, bonus: bonus() };
  return { credentials, target, current, stamp: digest(env, [credentials.stamp, rows, current]) };
}

function digest(env: Env, data: unknown) {
  return createHmac('sha256', env.APP_KEY).update('legacy-card-v1\0').update(JSON.stringify(data)).digest('hex');
}

async function uniqueId(tx: DbClient, cardId: string, id?: number) {
  const matches = await tx.select({ id: card.id }).from(card).where(eq(card.cardId, cardId)).limit(2);
  if (id ? matches.length !== 1 || matches[0].id !== id : matches.length) throw conflict();
}

// A singleton platform card cannot safely accept a second create while the
// first response is unknown. The reservation covers other operators and UUIDs.
export async function saveWechatCard(container: Container, actor: AdminAuthorityActor, env: CardEnv,
  form: WechatCardForm, requestId: string) {
  const path = '/wechat/card/' + requestId, body = digest(env, [env.WECHAT_LEGACY_CARD_AUTHORITY, form]);
  const locked = <T>(work: (tx: DbClient) => Promise<T>) =>
    withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
      if (live.divisionId || (live.level !== 0 && (live.legacyRuleIds.length || !live.keys.has(grant))))
        throw new AuthException('无权提交公众号会员卡', ApiErrorCode.ERR_AUTH);
      await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE MODE NOWAIT`);
      await tx.execute(sql`LOCK TABLE ONLY public.wechat_card, ONLY public.system_log IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      return work(tx);
    });
  const receipt = (tx: DbClient, action: string) => recordLegacyMutation(tx, {
    adminId: actor.id, page: '公众号会员卡保存', type, method: 'POST', action, path,
  });
  const history = (tx: DbClient) => tx.select().from(systemLog)
    .where(and(eq(systemLog.type, type), eq(systemLog.path, path))).orderBy(systemLog.id).limit(3);
  async function lastReceipt(tx: DbClient) {
    const [latest] = await tx.select().from(systemLog).where(eq(systemLog.type, type)).orderBy(desc(systemLog.id)).limit(1);
    if (latest && !/^(?:saved|rejected):[0-9a-f]{64}:[0-9a-f]{64}$/u.test(latest.action)) throw conflict();
    return latest?.id;
  }
  const plan = await locked(async tx => {
    const previous = await history(tx);
    if (previous.length) {
      if (previous.length !== 2 || previous.some(row => row.adminId !== actor.id || row.storeId || row.merchantId ||
          row.method !== 'POST') || !previous[0].action.startsWith('pending:' + body + ':') ||
          !/^pending:[0-9a-f]{64}:[0-9a-f]{64}$/u.test(previous[0].action)) throw conflict();
      const suffix = previous[0].action.slice(8);
      if (previous[1].action === 'rejected:' + suffix) throw rejected();
      if (previous[1].action !== 'saved:' + suffix) throw conflict();
      return null;
    }
    const last = await lastReceipt(tx);
    return { last, ...await snapshot(tx, env, form) };
  });
  if (!plan) return;
  async function verify(tx: DbClient) {
    const rows = await history(tx);
    if (!plan || rows.length !== 1 || rows[0].adminId !== actor.id ||
        rows[0].action !== 'pending:' + body + ':' + plan.stamp ||
        (await snapshot(tx, env, form)).stamp !== plan.stamp) throw conflict();
  }
  // Token and image reads can fail without leaving a reservation. Serialize
  // only when both images are ready, just before the first remote mutation.
  let reserved = false;
  const result = await publishMemberCard(env, plan.credentials, form, plan.target, async () => {
    await locked(async tx => {
      if (!reserved) {
        if (await lastReceipt(tx) !== plan.last || (await history(tx)).length) throw conflict();
        await receipt(tx, 'pending:' + body + ':' + plan.stamp);
      }
      await verify(tx);
    });
    reserved = true;
  }).catch(async (error: unknown) => {
    if (!reserved || !(error instanceof CardChannelRefused)) throw error;
    await locked(async tx => {
      await verify(tx);
      await receipt(tx, 'rejected:' + body + ':' + plan.stamp);
    });
    throw rejected();
  });
  await locked(async tx => {
    await verify(tx);
    const values = { ...form.row, especial: result.especial };
    const current = plan.current;
    if (!current) await uniqueId(tx, result.cardId);
    const [saved] = current
      ? await tx.update(card).set(values).where(and(active, eq(card.id, current.id))).returning()
      : await tx.insert(card).values({ ...values, cardId: result.cardId, addTime: Math.floor(Date.now()/1000) }).returning();
    if (!saved || saved.id < 1 || (current && saved.id !== current.id)) throw conflict();
    await receipt(tx, 'saved:' + body + ':' + plan.stamp);
    const rows = await tx.select().from(card).where(active).limit(2);
    if (rows.length !== 1 || rows[0].id !== saved.id || rows[0].cardId !== result.cardId ||
        (Object.keys(values) as (keyof typeof values)[]).some(key => rows[0][key] !== values[key])) throw conflict();
    await uniqueId(tx, result.cardId, saved.id);
  });
}
