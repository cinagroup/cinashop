import { and, eq, sql } from 'drizzle-orm';
import type { Env, WechatCallbackOutboxMessage } from '@/env';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { wechatCallbackEvent, wechatCallbackOutbox, type WechatCallbackEvent } from '@/models/schema/wechat_callback';
import { emitOperationalEvent } from '@/utils/observability';
import { readPersistedSeckillQrCallbackNews, type SeckillQrCallbackNews } from './SeckillQrCallbackNews';
import { prepareSeckillQrNewsSend, type SeckillQrNewsSendResult } from './SeckillQrNewsSender';

const now = () => Math.floor(Date.now() / 1000);
const storageError = () => new Error('seckill_qr_scan_storage_unavailable');

/** Called inside the original callback event/outbox transaction. Only the
 * verified encrypted ingress sets this marker. The durable receipt contains
 * neither the ticket nor the OpenID. Both stay on the bound original event. */
export async function persistSeckillQrScanInTx(tx: DbClient, event: WechatCallbackEvent, news: SeckillQrCallbackNews): Promise<void> {
  if (event.source !== 'official' || event.replyPayload?.seckillQrScan !== true || event.replyPayload.type !== 'transfer' ||
      event.appId !== news.appId || event.fromUser !== news.recipient || event.eventTime !== news.eventTime ||
      event.eventType !== news.eventType || !Number.isSafeInteger(news.ticketIssuedAt) || news.ticketIssuedAt <= 0) {
    throw new Error('seckill_qr_scan_admission_mismatch');
  }
  const rows = await tx.execute<{created: boolean; counted: boolean; retained: boolean}>(sql`
    WITH admitted AS MATERIALIZED (
      SELECT e.id, t.app_id,t.third_type,t.third_id,t.issued_at,t.expires_at
      FROM ONLY public.wechat_callback_event e
      JOIN ONLY public.seckill_default_qr_ticket_v1 t ON t.app_id=e.app_id AND t.ticket=e.payload->>'ticket'
      WHERE e.id=${event.id} AND e.replay_key=${event.replayKey} AND e.source='official'
        AND e.reply_payload @> '{"type":"transfer","seckillQrScan":true}'::jsonb
        AND e.msg_type='event' AND e.event_type IN ('subscribe','scan')
        AND e.payload->>'eventKey'=CASE WHEN e.event_type='subscribe' THEN 'qrscene_'||t.third_id::text
          WHEN t.third_id>0 THEN t.third_id::text END
        AND t.attempt IS NULL AND t.issued_at=${news.ticketIssuedAt}
        AND e.event_time BETWEEN t.issued_at AND t.expires_at
        AND ${now()} BETWEEN e.event_time AND t.expires_at FOR UPDATE OF t
    ), created AS (
      INSERT INTO public.seckill_qr_scan_delivery_v1(event_id,issued_at,expires_at)
      SELECT id,issued_at,expires_at FROM admitted ON CONFLICT(event_id) DO NOTHING RETURNING event_id
    ), counted AS (
      UPDATE ONLY public.seckill_default_qr_ticket_v1 t SET scan_count=t.scan_count+1
      FROM admitted a JOIN created c ON c.event_id=a.id
      WHERE (t.app_id,t.third_type,t.third_id)=(a.app_id,a.third_type,a.third_id) RETURNING 1
    ) SELECT EXISTS(SELECT 1 FROM created) AS created, EXISTS(SELECT 1 FROM counted) AS counted,
        EXISTS(SELECT 1 FROM ONLY public.seckill_qr_scan_delivery_v1 d
          JOIN admitted a ON (a.id,a.issued_at,a.expires_at)=(d.event_id,d.issued_at,d.expires_at)) AS retained`)
    .catch(() => { throw storageError(); });
  if (rows.length !== 1 || !(rows[0].created === true && rows[0].counted === true ||
      rows[0].created === false && rows[0].counted === false && rows[0].retained === true)) throw storageError();
}

/** Commit each state change before crossing the provider boundary. If a
 * commit response is lost it is unsafe to repeat the POST. A stranded
 * sending/unknown row is retained for explicit reconciliation. */
export async function processSeckillQrScanDelivery(container: Container, env: Env, address: WechatCallbackOutboxMessage): Promise<void> {
  const site = env.SECKILL_QR_CALLBACK_SITE_ORIGIN;
  if (!site) return;
  const [bound] = await withTx(container, async tx => {
    await tx.execute(sql`SET LOCAL search_path TO pg_catalog,public,pg_temp`);
    return tx.select({ event: wechatCallbackEvent, issuedAt: sql<number>`d.issued_at::float8`,
      expiresAt: sql<number>`d.expires_at::float8` }).from(wechatCallbackEvent)
      .innerJoin(wechatCallbackOutbox, eq(wechatCallbackOutbox.eventId, wechatCallbackEvent.id))
      .innerJoin(sql`ONLY public.seckill_qr_scan_delivery_v1 AS d`, sql`d.event_id=${wechatCallbackEvent.id} AND d.state='pending'`)
      .where(and(eq(wechatCallbackEvent.id, address.eventId), eq(wechatCallbackEvent.source, 'official'),
        eq(wechatCallbackOutbox.id, address.outboxId), eq(wechatCallbackEvent.replayKey, address.replayKey),
        eq(wechatCallbackOutbox.replayKey, address.replayKey))).limit(1);
  });
  if (!bound) return;
  if (bound.event.replyPayload.seckillQrScan !== true || bound.event.replyPayload.type !== 'transfer') throw storageError();
  const news = bound.expiresAt >= now() ? await readPersistedSeckillQrCallbackNews(container, env, bound.event, site) : null;
  if (!news || news.ticketIssuedAt !== bound.issuedAt) {
    await withTx(container, tx => tx.execute(sql`UPDATE ONLY public.seckill_qr_scan_delivery_v1
      SET state='skipped' WHERE event_id=${address.eventId} AND state='pending' AND issued_at=${bound.issuedAt}`));
    return;
  }
  if (news.appId !== bound.event.appId || news.recipient !== bound.event.fromUser ||
      news.eventType !== bound.event.eventType || news.eventTime !== bound.event.eventTime) throw storageError();
  const submit = await prepareSeckillQrNewsSend(container, env, { ...news, expiresAt: bound.expiresAt });
  const attempt = crypto.randomUUID();
  const reserved = await withTx(container, tx => tx.execute(sql`
    UPDATE ONLY public.seckill_qr_scan_delivery_v1 d SET state='sending',attempt=${attempt}::uuid
    FROM ONLY public.wechat_callback_event e JOIN ONLY public.seckill_default_qr_ticket_v1 t
      ON t.app_id=e.app_id AND t.ticket=e.payload->>'ticket'
    WHERE d.event_id=${address.eventId} AND d.event_id=e.id AND e.replay_key=${address.replayKey}
      AND d.state='pending' AND t.attempt IS NULL AND t.issued_at=d.issued_at AND d.issued_at=${bound.issuedAt}
      AND t.expires_at=d.expires_at AND d.expires_at>=${now()} RETURNING d.event_id`));
  if (!reserved.length) return;
  let result: SeckillQrNewsSendResult;
  try { result = await submit(); }
  catch { result = { outcome: 'unknown' }; }
  const state = result.outcome === 'not_submitted' ? 'pending' : result.outcome;
  const finished = await withTx(container, tx => tx.execute(sql`UPDATE ONLY public.seckill_qr_scan_delivery_v1
    SET state=${state},attempt=${state === 'pending' ? null : attempt}::uuid,
      provider_code=${result.outcome === 'rejected' ? result.code : null},available_at=${now() + 60}
    WHERE event_id=${address.eventId} AND state='sending' AND attempt=${attempt}::uuid RETURNING event_id`));
  if (finished.length !== 1) throw storageError();
  if (state === 'pending') throw new Error('seckill_qr_news_not_submitted');
  if (state === 'unknown' || state === 'rejected') emitOperationalEvent('warn', {
    event: 'seckill_qr_news_send', component: 'queue', operation: 'wechat_customer_service',
    outcome: state === 'unknown' ? 'unknown' : 'failure', errorCode: state,
  });
}

/** Rotate through due receipts even if an old event is repeatedly deferred.
 * The dispatch lease expires on send failure. It never releases a send attempt. */
export async function dispatchPendingSeckillQrScans(container: Container, env: Env): Promise<number> {
  if (!env.SECKILL_QR_CALLBACK_SITE_ORIGIN) return 0;
  const time = now();
  const rows = await withTx(container, tx => tx.execute<{eventId: number; outboxId: number; replayKey: string}>(sql`
    WITH due AS (
      SELECT d.event_id,o.id AS outbox_id,e.replay_key FROM ONLY public.seckill_qr_scan_delivery_v1 d
      JOIN ONLY public.wechat_callback_event e ON e.id=d.event_id
      JOIN ONLY public.wechat_callback_outbox o ON o.event_id=e.id AND o.replay_key=e.replay_key
      WHERE d.state='pending' AND d.available_at<=${time}
      ORDER BY d.available_at,d.event_id LIMIT 50 FOR UPDATE OF d SKIP LOCKED
    ) UPDATE ONLY public.seckill_qr_scan_delivery_v1 d SET available_at=${time + 300} FROM due
      WHERE d.event_id=due.event_id RETURNING d.event_id::float8 AS "eventId",
        due.outbox_id::float8 AS "outboxId",due.replay_key AS "replayKey"`));
  if (rows.length > 50 || rows.some(r => !Number.isSafeInteger(r.eventId) || r.eventId <= 0 ||
      !Number.isSafeInteger(r.outboxId) || r.outboxId <= 0 || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(r.replayKey))) throw storageError();
  if (rows.length) await env.ORDER_QUEUE.sendBatch(rows.map(({eventId,outboxId,replayKey}) => ({
    body: { action: 'processWechatCallbackOutbox', eventId,outboxId,replayKey }, contentType: 'json',
  })));
  return rows.length;
}
