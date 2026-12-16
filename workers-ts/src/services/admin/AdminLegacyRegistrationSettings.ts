import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { legacyCache, storeCouponIssue as issue, systemConfig as config, systemLog } from '@/models/schema';
import { AdminNewcomerService, normalizeRegisterConfig, parseStoredValue, REGISTER_CONFIG_KEYS as keys, writeRegisterSettings } from '@/services/activity/AdminNewcomerService';
import { normalizeConfigScalar } from '@/utils/config';
import { HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { checkLegacyUserConfig, startLegacyUserConfigWrite, verifyLegacyUserConfigWrite } from './AdminLegacyUserConfigAuthority';
import { catalogIntent, lockRegistrationGoods, registrationCatalog, verifyRegistrationCatalog } from './AdminLegacyRegistrationCatalog';
import { levelActivationHash } from './AdminLevelActivationInput';
import { adminReadSnapshot } from './AdminReadSnapshot';

const invalid = () => new ValidateException('注册设置字段、版本或请求标识无效');
const unavailable = () => new ServiceUnavailableException('注册设置历史记录不完整或重复，请先核对');
const conflict = () => new HttpApiException('注册设置版本或请求内容已变化', 409, 409);
const type = 'register_config';
const journal = /^v1;p=([a-f0-9]{64});b=([a-f0-9]{64});a=([a-f0-9]{64})$/u;
const agreementKey = 'newcomer_agreement';
const required = [...keys, agreementKey, 'revision', 'request_id'];

function parse(body: Record<string, unknown>) {
  const { request_id: requestId, revision } = body;
  const catalog = catalogIntent(body);
  if (Object.keys(body).length !== required.length + (catalog ? 2 : 0) || !required.every(key => Object.hasOwn(body, key))
    || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)
    || typeof requestId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(requestId)
    || typeof body.newcomer_agreement !== 'string' || /[<>\p{Cf}\p{Cs}]/u.test(body.newcomer_agreement)) throw invalid();
  for (const key of keys) {
    const value = body[key];
    if (key === 'routine_auth_type' || key === 'register_give_coupon') {
      if (!Array.isArray(value) || value.some(id => !Number.isInteger(id) || id <= 0)) throw invalid();
    } else if (key === 'newcomer_limit_time' || key === 'register_give_integral') {
      if (!Number.isInteger(value)) throw invalid();
    } else if (key === 'first_order_discount' || key === 'first_order_discount_limit' || key === 'register_give_money') {
      if (typeof value !== 'string' || !value.trim()) throw invalid();
    } else if (value !== 0 && value !== 1) throw invalid();
  }
  const normalized = normalizeRegisterConfig(body);
  if (normalized.values.register_coupon_status === 1 && !(normalized.values.register_give_coupon as number[]).length)
    throw new ValidateException('启用注册赠券时请选择可用发行券');
  return { revision, requestId, normalized, catalog };
}

async function snapshot(tx: DbClient) {
  const rows = await tx.select({ id: config.id, name: config.menuName, value: config.value, sort: config.sort,
    version: sql<string>`xmin::text` }).from(config).where(and(eq(config.isStore, 0), inArray(config.menuName, [...keys])))
    .orderBy(config.id).limit(keys.length + 1);
  const [agreement] = await tx.select({ value: sql<string | null>`case when octet_length(${legacyCache.result}) <= 800002 then ${legacyCache.result} end`,
    expiry: legacyCache.expireTime, version: sql<string>`xmin::text` })
    .from(legacyCache).where(eq(legacyCache.key, agreementKey));
  const revision = await levelActivationHash({ domain: 'legacy-platform-registration-v1', rows, agreement });
  return { revision, rows, agreement };
}

async function read(tx: DbClient) {
  const { revision, rows, agreement } = await snapshot(tx);
  const byKey = new Map(rows.map(row => [row.name, row.value]));
  if (byKey.size !== rows.length) throw unavailable();
  let text = '';
  if (agreement) {
    if (agreement.expiry !== 0 || agreement.value === null) throw unavailable();
    let decoded: unknown;
    try { decoded = JSON.parse(agreement.value); } catch { throw unavailable(); }
    if (typeof decoded !== 'string' || decoded.length > 200000 || /[<>\p{Cf}\p{Cs}]/u.test(decoded)) throw unavailable();
    text = decoded;
  }
  // The modern reader tolerates malformed legacy scalar values. A versioned
  // replacement must never present those values as editable defaults.
  const settings = Object.fromEntries(keys.map(key => {
    const raw = byKey.get(key);
    if (raw === undefined) return [key, parseStoredValue(key, undefined)];
    if (key === 'routine_auth_type' || key === 'register_give_coupon') {
      let list: unknown;
      try { list = JSON.parse(raw); } catch { throw unavailable(); }
      if (!Array.isArray(list) || !list.every(Number.isInteger)) throw unavailable();
      return [key, list];
    }
    const value = normalizeConfigScalar(raw);
    if (['register_give_money', 'first_order_discount', 'first_order_discount_limit'].includes(key)) {
      if (!/^\d{1,10}(?:\.\d{1,2})?$/u.test(value)) throw unavailable();
      return [key, value];
    }
    if (!(['newcomer_limit_time', 'register_give_integral'].includes(key) ? /^\d{1,10}$/u : /^[01]$/u).test(value))
      throw unavailable();
    return [key, Number(value)];
  }));
  try { normalizeRegisterConfig(settings); } catch { throw unavailable(); }
  return { settings, newcomer_agreement: text, revision, missing_keys: keys.filter(key => !byKey.has(key)) };
}

export function registrationSettings(container: Container, actor: AdminAuthorityActor) {
  return adminReadSnapshot(container, async ({ db }) => {
    await checkLegacyUserConfig(db, actor, false);
    const view = await read(db), catalog = await registrationCatalog(db);
    const ids = view.settings.register_give_coupon as number[];
    const selected = ids.length ? await db.select({ id: issue.id, title: issue.title, coupon_title: issue.couponTitle,
      coupon_price: issue.couponPrice, use_min_price: issue.useMinPrice, remain_count: issue.remainCount,
      is_permanent: issue.isPermanent, status: issue.status }).from(issue)
      .where(and(inArray(issue.id, ids), eq(issue.appType, 0), eq(issue.isDel, 0))).orderBy(issue.id) : [];
    await checkLegacyUserConfig(db, actor, false);
    return { ...view, ...catalog, selected_coupons: selected.map(({ coupon_title, ...row }) => ({ ...row, title: row.title || coupon_title })) };
  });
}

export async function saveRegistrationSettings(container: Container, env: Env, actor: AdminAuthorityActor, body: Record<string, unknown>) {
  const { requestId, revision, normalized, catalog } = parse(body);
  const payload = await levelActivationHash({ normalized, revision, catalog });
  const path = '/setting/config/user/register/request/' + requestId;
  const committed = await withTx(container, async tx => {
    await startLegacyUserConfigWrite(tx, actor, actor.id);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin-newcomer-register-config'))`);
    await tx.execute(sql`LOCK TABLE ${config} IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const logs = await tx.select({ action: systemLog.action, method: systemLog.method }).from(systemLog)
      .where(and(eq(systemLog.adminId, actor.id), eq(systemLog.type, type), eq(systemLog.path, path))).limit(2);
    if (logs.length) {
      const match = journal.exec(logs[0].action);
      if (logs.length !== 1 || logs[0].method !== 'POST' || !match || match[1] !== payload || match[2] !== revision) throw conflict();
      await checkLegacyUserConfig(tx, actor, true);
      return match[3];
    }
    await tx.select({ key: legacyCache.key }).from(legacyCache).where(eq(legacyCache.key, agreementKey)).for('update', { noWait: true });
    const before = await read(tx);
    if (before.revision !== revision) throw conflict();
    const now = Math.floor(Date.now() / 1000);
    const ids = normalized.values.register_give_coupon as number[];
    if (ids.length) {
      // Match the issuance and use windows in StoreNewcomerService at
      // whole-second precision. Lock only eligible, non-SVIP issue IDs.
      const at = sql`(to_timestamp(${now}) AT TIME ZONE 'UTC')`;
      const coupons = await tx.select({ id: issue.id }).from(issue).where(and(inArray(issue.id, ids),
        eq(issue.appType, 0), eq(issue.isDel, 0), eq(issue.status, 1),
        sql`(${issue.remainCount} > 0 OR ${issue.isPermanent} = 1)`,
        sql`((${issue.startTime} IS NULL AND ${issue.endTime} IS NULL)
          OR (${issue.startTime} <= ${at} AND ${issue.endTime} >= ${at}))`,
        sql`(${issue.day} > 0 OR (${issue.day} = 0 AND ${issue.useEndTime} >= ${at}))`))
        .orderBy(issue.id).for('share', { noWait: true });
      if (coupons.length !== ids.length)
        throw new ValidateException('注册赠券已失效或仅限付费会员');
    }
    if (catalog) {
      await lockRegistrationGoods(tx, normalized.products);
      if ((await registrationCatalog(tx)).catalog_revision !== catalog) throw conflict();
    }
    await writeRegisterSettings(tx, normalized, now);
    let catalogVersion: string | undefined;
    if (catalog) {
      await new AdminNewcomerService(container, env).replaceCatalog(tx, normalized.products, now);
      const written = await registrationCatalog(tx);
      verifyRegistrationCatalog(written, normalized.products);
      catalogVersion = written.catalog_revision;
    }
    const after = await read(tx);
    if (after.missing_keys.length || after.newcomer_agreement !== normalized.agreement
      || JSON.stringify(after.settings) !== JSON.stringify(normalized.values)) throw conflict();
    const action = `v1;p=${payload};b=${revision};a=${after.revision}`;
    await tx.insert(systemLog).values({ adminId: actor.id, type, path, method: 'POST', action, addTime: now });
    await verifyLegacyUserConfigWrite(tx, actor, { type, path, action, after: after.revision }, async () => {
      if (catalogVersion && (await registrationCatalog(tx)).catalog_revision !== catalogVersion) throw conflict();
      return (await snapshot(tx)).revision;
    });
    return after.revision;
  });
  const cache = await Promise.allSettled(keys.map(key => Promise.resolve().then(() => env.CONFIG_KV.delete('cfg_' + key))));
  return { committed: true, revision: committed, request_id: requestId,
    cache_status: cache.every(result => result.status === 'fulfilled') ? 'cleared' : 'pending' };
}
