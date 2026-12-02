import { sql } from 'drizzle-orm';
import type { WechatCallbackEvent } from '@/models/schema';
import type { Env } from '@/env';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { integralPublicH5Origin } from '@/services/activity/IntegralProductDetailData';
import { publicProductPictures, renderProductPictures } from '@/services/activity/ProductAssetPolicy';
import { assertAuthority, validOwner, type SeckillQrOwner } from '@/services/activity/SeckillDefaultQrAuthority';
import { describeSeckillDefaultQr } from '@/services/activity/SeckillDefaultQrContract';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { readOfficialAccountCallbackConfigInTx } from './OfficialAccountRuntimeConfig';
import {
  decryptWechatCallback, normalizeWechatCallback, verifyWechatEncryptedSignature,
  wechatEncryptedXmlValue, type WechatCallbackQuery,
} from './WechatCallbackCrypto';

type Ticket = SeckillQrOwner & {
  thirdType: string; thirdId: number; requestTime: string; requestStatus: string;
  issuedAt: number; ttl: number; expiresAt: number;
};
export interface SeckillQrCallbackNews {
  readonly appId: string;
  readonly recipient: string;
  readonly ticketIssuedAt: number;
  readonly eventType: 'scan' | 'subscribe';
  readonly eventTime: number;
  readonly article: { title: string; description: string; url: string; image: string };
}

function unavailable(): never { throw new ServiceUnavailableException('秒杀扫码消息来源暂不可用'); }

async function prepareSnapshot(tx: DbClient) {
  await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
  await tx.execute(sql`SET LOCAL search_path TO pg_catalog,public,pg_temp`);
  await tx.execute(sql`SET LOCAL lock_timeout='2s'`);
  await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
  const rows = await tx.execute<{ safe: boolean }>(sql`SELECT pg_catalog.count(*)=7 AND
    COALESCE(pg_catalog.bool_and(c.relkind='r' AND c.relpersistence='p' AND NOT c.relispartition
      AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity
      AND pg_catalog.to_regclass(c.relname::text)=c.oid
      AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)),false) AS safe
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('system_config','seckill_default_qr_ticket_v1',
      'store_seckill','store_product','system_store','system_supplier','system_attachment')`);
  if (rows.length !== 1 || rows[0].safe !== true) unavailable();
}

async function findTicket(tx: DbClient, appId: string, ticket: string): Promise<Ticket | null> {
  let rows: Ticket[];
  try {
    rows = await tx.execute<Ticket>(sql`SELECT third_type AS "thirdType", third_id AS "thirdId",
      activity_id AS "activityId", base_product_id AS "baseProductId", owner_type AS "ownerType",
      owner_relation_id AS "ownerRelationId", request_time AS "requestTime", request_status AS "requestStatus",
      issued_at::float8 AS "issuedAt", provider_ttl AS ttl, expires_at::float8 AS "expiresAt"
      FROM ONLY public.seckill_default_qr_ticket_v1
      WHERE app_id=${appId} AND ticket=${ticket} AND attempt IS NULL LIMIT 2`);
  } catch {
    // Drizzle exceptions can contain the complete ticket query and bound values.
    return unavailable();
  }
  if (rows.length > 1) return unavailable();
  return rows[0] ?? null;
}

// PHP treats SCAN "0" as false, while subscribe "qrscene_0" is truthy.
export function seckillQrScene(msgType: string, eventType: string, key: unknown): number | null {
  if (msgType !== 'event' || typeof key !== 'string') return null;
  const match = eventType === 'subscribe' ? /^qrscene_(0|[1-9]\d{0,9})$/u.exec(key)
    : eventType === 'scan' ? /^([1-9]\d{0,9})$/u.exec(key) : null;
  if (!match) return null;
  const id = Number(match[1]);
  return id <= 2_147_483_647 ? id : null;
}

function matchesEvent(row: Ticket, uid: number, eventTime: number) {
  if (!validOwner(row) || !Number.isInteger(row.ttl) || row.ttl < 1 || row.ttl > 30 * 86400 ||
      !Number.isSafeInteger(row.issuedAt) || row.issuedAt <= 0 || !Number.isSafeInteger(row.expiresAt) ||
      row.expiresAt !== row.issuedAt + row.ttl) return unavailable();
  const now = Math.floor(Date.now() / 1000);
  return row.thirdId === uid && row.issuedAt <= eventTime && eventTime <= now && now <= row.expiresAt;
}

// PHP concatenates the display values verbatim. Preserve those bytes when the
// existing H5 destination still parses them as precisely the four bound hints.
function newsUrl(origin: string, row: Ticket, canonicalPath: string): string {
  const canonical = new URL(canonicalPath, origin);
  const raw = origin + canonical.pathname + `?type=1&id=${row.activityId}&spid=${row.thirdId}&time=${row.requestTime}&status=${row.requestStatus}`;
  const target = new URL(raw);
  if (target.href !== raw || target.hash || target.origin !== origin || target.pathname !== canonical.pathname ||
      target.searchParams.toString() !== canonical.searchParams.toString()) return unavailable();
  return raw;
}

/** Prepare the one news article PHP hands to OfficialAccount::staffSend.
 * The supplied site is the separately admitted legacy site_url observation.
 * This read-only operation does not count scans, send a provider message, or
 * supply a passive XML reply. Delivery needs its own durable deduplication. */
export async function readSeckillQrCallbackNews(
  container: Container, env: Env, query: WechatCallbackQuery, outerXml: string, admittedSiteOrigin: string,
): Promise<SeckillQrCallbackNews | null> {
  return readNews(container, env, admittedSiteOrigin, { query, outerXml });
}

/** Queue callers first join the encrypted-only receipt to the immutable event
 * and its outbox address. A persisted callback alone cannot authorize sending. */
export function readPersistedSeckillQrCallbackNews(
  container: Container, env: Env, event: WechatCallbackEvent, admittedSiteOrigin: string,
): Promise<SeckillQrCallbackNews | null> {
  return readNews(container, env, admittedSiteOrigin, { event });
}

async function readNews(container: Container, env: Env, admittedSiteOrigin: string,
  source: { query: WechatCallbackQuery; outerXml: string } | { event: WechatCallbackEvent }): Promise<SeckillQrCallbackNews | null> {
  const snapshot = await withTx(container, async tx => {
    await prepareSnapshot(tx);
    const config = await readOfficialAccountCallbackConfigInTx(tx, env);
    if (config.mode === 0) throw new ValidateException('该公众号未准入加密扫码回调');
    let callback;
    if ('event' in source) {
      const event = source.event;
      if (event.source !== 'official' || event.appId !== config.appId || event.replyPayload.seckillQrScan !== true ||
          event.replyPayload.type !== 'transfer' || !event.fromUser || event.fromUser !== event.payload.fromUser) return unavailable();
      callback = event;
    } else {
      const encrypted = wechatEncryptedXmlValue(source.outerXml);
      await verifyWechatEncryptedSignature(source.query, encrypted, config.token);
      const xml = decryptWechatCallback(encrypted, config.aesKey, config.appId);
      callback = await normalizeWechatCallback(xml, 'official', config.appId);
    }
    const { eventType, eventTime, payload } = callback;
    if ((eventType !== 'scan' && eventType !== 'subscribe') || typeof payload.fromUser !== 'string' ||
        typeof payload.ticket !== 'string' || !payload.ticket) return null;
    const scene = seckillQrScene(callback.msgType, eventType, payload.eventKey);
    if (scene === null) return null;
    const row = await findTicket(tx, config.appId, payload.ticket);
    if (!row || !matchesEvent(row, scene, eventTime)) return null;
    const descriptor = describeSeckillDefaultQr({
      activityId: row.activityId, uid: row.thirdId, shareQrcodeTruthy: true,
      request: { time: row.requestTime, status: row.requestStatus, timeId: 0, isWechat: true, isSsl: true },
    });
    if (descriptor.kind !== 'temporary' || !descriptor.fitsLegacyColumn || descriptor.thirdType !== row.thirdType) return unavailable();
    const origin = integralPublicH5Origin(env.PUBLIC_H5_ORIGIN);
    if (!origin || admittedSiteOrigin !== origin) return unavailable();
    // A sharer's UID is a display/referral hint, never the scanner's login.
    await assertAuthority(tx, row, { uid: 0, authVersion: '', expiresAt: 0 }, false);
    const products = await tx.execute<{ title: string; description: string; image: string }>(sql`
      SELECT store_name AS title, info AS description, image FROM ONLY public.store_seckill
      WHERE id=${row.activityId} AND product_id=${row.baseProductId} AND type=${row.ownerType}
        AND relation_id=${row.ownerRelationId} AND is_show=1 AND is_del=0 AND status=1 LIMIT 2`);
    if (products.length !== 1) return unavailable();
    const { title, description, image } = products[0];
    // Store catalogue images use the platform media library. The store ID
    // above still binds the ticket, activity, product and visible store.
    const mediaOwner = row.ownerType === 1 ? { type: 0, relationId: 0 } : { type: row.ownerType, relationId: row.ownerRelationId };
    const [reference] = await publicProductPictures(tx, [{ ...mediaOwner, image }], 256);
    if (image && !reference) return unavailable();
    return { appId: config.appId, recipient: payload.fromUser, eventType, eventTime, title, description,
      reference, origin, ticketIssuedAt: row.issuedAt, url: newsUrl(origin, row, descriptor.newsPath), expiresAt: row.expiresAt } as const;
  });
  if (!snapshot) return null;
  const [rendered] = await renderProductPictures(env.APP_KEY, [snapshot.reference]);
  if (snapshot.reference && !rendered) return unavailable();
  const image = rendered ? new URL(rendered, snapshot.origin) : null;
  if (image && (image.origin !== snapshot.origin || image.username || image.password)) return unavailable();
  if (snapshot.expiresAt < Math.floor(Date.now() / 1000)) return null;
  return { appId: snapshot.appId, recipient: snapshot.recipient, ticketIssuedAt: snapshot.ticketIssuedAt, eventType: snapshot.eventType, eventTime: snapshot.eventTime,
    article: { title: snapshot.title, description: snapshot.description, image: image?.href ?? '', url: snapshot.url } };
}
