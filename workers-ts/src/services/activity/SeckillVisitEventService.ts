import { sql } from 'drizzle-orm';
import type { DB } from '@/dao/BaseDao';
import type { Env } from '@/env';
import { withTx, type Container } from '@/lib/di';
import { ValidateException } from '@/utils/errors';
import { captureSeckillVisitReadReceipt, recordSeckillVisitInTransaction,
  type SeckillVisitReadReceipt, type SeckillVisitWriteResult } from './SeckillVisitService';

export interface SeckillVisitMessage { action: 'processSeckillVisit'; eventId: string }
export type SeckillVisitConsumeResult = Readonly<{
  outcome: 'processed' | 'already_processed'; result: SeckillVisitWriteResult;
}>;

interface EventRow extends SeckillVisitReadReceipt {
  eventId: string; createdAt: number; state: 'pending' | 'processed';
  processedAt: number | null; result: SeckillVisitWriteResult | null;
}
type EventDb = Pick<DB, 'execute'>;
type JobClock = () => number;
const systemClock: JobClock = () => Math.floor(Date.now() / 1000);
const MAX_INT32 = 2_147_483_647;
const MAX_PENDING = 100;
const eventKeys = ['eventId','uid','activityId','baseProductId','createdAt','state','processedAt','result'] as const;
const invalidEvent = (): never => { throw new Error('秒杀浏览事件回执无效'); };

function exactObject(value: unknown, keys: readonly string[], invalid: () => never): Record<string, unknown> {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
      Reflect.ownKeys(value).length !== keys.length) return invalid();
  const result: Record<string, unknown> = Object.create(null);
  for (const key of keys) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d?.enumerable || !('value' in d)) return invalid();
    result[key] = d.value;
  }
  return result;
}

function eventUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value);
}
function timeValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_INT32;
}
function currentTime(clock: JobClock): number {
  const value = clock();
  if (!timeValue(value)) throw new ValidateException('秒杀浏览事件时间无效');
  return value;
}
function resultValue(value: unknown): value is SeckillVisitWriteResult {
  return value === 'inserted' || value === 'incremented' || value === 'throttled';
}

function messageFor(eventId: string): Readonly<SeckillVisitMessage> {
  if (!eventUuid(eventId)) return invalidEvent();
  return Object.freeze({ action: 'processSeckillVisit', eventId });
}

/** Queue payload is an opaque UUID reference, never UID/product/lifecycle data. */
export function captureSeckillVisitMessage(value: unknown): Readonly<SeckillVisitMessage> {
  const r = exactObject(value, ['action','eventId'], () => { throw new Error('秒杀浏览事件消息无效'); });
  if (r.action !== 'processSeckillVisit' || !eventUuid(r.eventId)) throw new Error('秒杀浏览事件消息无效');
  return messageFor(r.eventId);
}

function captureEventRow(value: unknown, expectedId: string): EventRow {
  const r = exactObject(value, eventKeys, invalidEvent);
  if (r.eventId !== expectedId || !eventUuid(r.eventId) || !timeValue(r.createdAt)) return invalidEvent();
  const receipt = captureSeckillVisitReadReceipt({ uid: r.uid, activityId: r.activityId,
    baseProductId: r.baseProductId } as SeckillVisitReadReceipt);
  if (r.state === 'pending' && r.processedAt === null && r.result === null) {
    return { ...receipt, eventId: expectedId, createdAt: r.createdAt, state: 'pending', processedAt: null, result: null };
  }
  if (r.state === 'processed' && timeValue(r.processedAt) && resultValue(r.result)) {
    return { ...receipt, eventId: expectedId, createdAt: r.createdAt, state: 'processed', processedAt: r.processedAt, result: r.result };
  }
  return invalidEvent();
}

function requireEventRow(rows: unknown, eventId: string): EventRow {
  if (!Array.isArray(rows) || rows.length !== 1) return invalidEvent();
  return captureEventRow(rows[0], eventId);
}

const eventFields = sql`event_id::text AS "eventId", uid, activity_id AS "activityId", base_product_id AS "baseProductId",
  created_at AS "createdAt", state, processed_at AS "processedAt", result`;

async function prepareTransaction(tx: EventDb, readOnly = false) {
  if (readOnly) await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ ONLY`);
  else await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ WRITE`);
  await tx.execute(sql`SET LOCAL search_path TO pg_catalog,public,pg_temp`);
  await tx.execute(sql`SET LOCAL lock_timeout='2s'`);
  await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
}

async function assertExistingVisitTables(tx: EventDb): Promise<void> {
  // The legacy writer uses model-defined unqualified table names. Reject a
  // missing public table/temporary substitute or RLS-hidden aggregate set.
  // This is only a runtime guard, not target catalog/owner/all-writer proof.
  const rows = await tx.execute<{safe: boolean}>(sql`SELECT pg_catalog.count(*)=2 AND COALESCE(pg_catalog.bool_and(
    c.oid=pg_catalog.to_regclass(c.relname::text) AND c.relkind='r' AND c.relpersistence='p' AND NOT c.relispartition
    AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)),false) AS safe
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('store_product_log','store_visit')`);
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.safe !== true) throw new Error('秒杀浏览记录目标表无效');
}

/** Server-side producer candidate, called only after the complete successful
 * default read is built, using identities captured by its admitted read.
 * Neither the receipt shape nor a valid UUID authenticates an HTTP request.
 * Do not create an event for SKU view, a failed detail or request-supplied UID.
 * This returns only after commit; dispatch after return, never inside the
 * transaction. If commit succeeds but return/send fails, bounded pending
 * recovery can redispatch its opaque ID. A new invocation is a new event,
 * not a retry identity for an earlier uncertain producer commit. */
export async function createSeckillVisitEvent(container: Container, receipt: SeckillVisitReadReceipt,
  clock: JobClock = systemClock): Promise<Readonly<SeckillVisitMessage>> {
  const captured = captureSeckillVisitReadReceipt(receipt);
  const eventId = crypto.randomUUID(), createdAt = currentTime(clock);
  const message = messageFor(eventId);
  await withTx(container, async tx => {
    await prepareTransaction(tx);
    const row = requireEventRow(await tx.execute(sql`INSERT INTO public.seckill_visit_event_v1
      (event_id,uid,activity_id,base_product_id,created_at,state,processed_at,result)
      VALUES (${eventId}::uuid,${captured.uid},${captured.activityId},${captured.baseProductId},${createdAt},'pending',NULL,NULL)
      RETURNING ${eventFields}`), eventId);
    if (row.uid !== captured.uid || row.activityId !== captured.activityId || row.baseProductId !== captured.baseProductId ||
        row.createdAt !== createdAt || row.state !== 'pending') return invalidEvent();
  });
  return message;
}

/** Candidate exactly-once storage consumer per durable event ID. Receipt row
 * lock, both legacy writes and processed marker share one physical write tx;
 * the caller still needs actual target-role and native transaction admission.
 * The legacy activity and user can have changed since the admitted read; never
 * infer them from a new current lookup or a raw queue body. A committed retry
 * returns its previous marker without a new log, aggregate or clock reading. */
export async function consumeSeckillVisitEvent(container: Container, value: unknown,
  clock: JobClock = systemClock): Promise<SeckillVisitConsumeResult> {
  const { eventId } = captureSeckillVisitMessage(value);
  return withTx(container, async tx => {
    await prepareTransaction(tx);
    const locked = requireEventRow(await tx.execute(sql`SELECT ${eventFields}
      FROM ONLY public.seckill_visit_event_v1 WHERE event_id=${eventId}::uuid FOR UPDATE`), eventId);
    if (locked.state === 'processed' && locked.result !== null) {
      return Object.freeze({ outcome: 'already_processed', result: locked.result } as const);
    }
    if (locked.state !== 'pending') return invalidEvent();
    await assertExistingVisitTables(tx);
    const { uid, activityId, baseProductId, createdAt } = locked;
    const result = await recordSeckillVisitInTransaction(tx, { uid, activityId, baseProductId }, clock);
    const processedAt = currentTime(clock);
    const row = requireEventRow(await tx.execute(sql`UPDATE ONLY public.seckill_visit_event_v1
      SET state='processed',processed_at=${processedAt},result=${result}
      WHERE event_id=${eventId}::uuid AND uid=${uid} AND activity_id=${activityId} AND base_product_id=${baseProductId}
      AND created_at=${createdAt} AND state='pending' AND processed_at IS NULL AND result IS NULL
      RETURNING ${eventFields}`), eventId);
    if (row.uid !== uid || row.activityId !== activityId || row.baseProductId !== baseProductId || row.createdAt !== createdAt ||
        row.state !== 'processed' || row.result !== result || row.processedAt !== processedAt) return invalidEvent();
    return Object.freeze({ outcome: 'processed', result } as const);
  });
}

/** Bounded, stable oldest-first pending recovery. Does not mark sent, claim or
 * call the queue/provider. Repeated dispatch may duplicate messages by design;
 * the locked consumer is the one that suppresses duplicate storage writes.
 * The scheduled queue sweep uses listPendingSeckillVisitPage for continued scans. */
export async function listPendingSeckillVisitMessages(container: Container, limit = MAX_PENDING): Promise<Readonly<SeckillVisitMessage>[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PENDING) throw new ValidateException('秒杀浏览事件恢复数量无效');
  return withTx(container, async tx => {
    await prepareTransaction(tx, true);
    const rows = await tx.execute(sql`SELECT event_id::text AS "eventId" FROM ONLY public.seckill_visit_event_v1
      WHERE state='pending' ORDER BY created_at ASC,event_id ASC LIMIT ${limit}`);
    if (!Array.isArray(rows) || rows.length > limit) return invalidEvent();
    const seen = new Set<string>();
    return rows.map(value => {
      const { eventId } = exactObject(value, ['eventId'], invalidEvent);
      if (!eventUuid(eventId) || seen.has(eventId)) return invalidEvent();
      seen.add(eventId);
      return messageFor(eventId);
    });
  });
}

export interface SeckillVisitRecoveryCursor { readonly createdAt: number; readonly eventId: string }
export interface SeckillVisitRecoveryPage {
  readonly messages: readonly Readonly<SeckillVisitMessage>[];
  readonly next: Readonly<SeckillVisitRecoveryCursor> | null;
}

function recoveryCursor(value: unknown): SeckillVisitRecoveryCursor {
  const row = exactObject(value, ['createdAt', 'eventId'], invalidEvent);
  if (!timeValue(row.createdAt) || !eventUuid(row.eventId)) return invalidEvent();
  return { createdAt: row.createdAt, eventId: row.eventId };
}

function later(a: SeckillVisitRecoveryCursor, b: SeckillVisitRecoveryCursor): boolean {
  return a.createdAt > b.createdAt || (a.createdAt === b.createdAt && a.eventId > b.eventId);
}

/** Keyset recovery for a bounded scheduler sweep. A persistently unprocessable
 * oldest event must not prevent later pending events from being redispatched.
 * The cursor identifies only a scan position. Scheduled sweeps hold through
 * fixed across pages and restart at null on the next tick to cover late rows. */
export async function listPendingSeckillVisitPage(container: Container, limit = MAX_PENDING,
  after: SeckillVisitRecoveryCursor | null = null, through?: number): Promise<SeckillVisitRecoveryPage> {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PENDING) throw new ValidateException('秒杀浏览事件恢复数量无效');
  const cursor = after === null ? null : recoveryCursor(after);
  if (through !== undefined && (!timeValue(through) || (cursor && cursor.createdAt > through))) return invalidEvent();
  return withTx(container, async tx => {
    await prepareTransaction(tx, true);
    const rows = await tx.execute(sql`SELECT created_at AS "createdAt",event_id::text AS "eventId"
      FROM ONLY public.seckill_visit_event_v1 WHERE state='pending'
      ${through === undefined ? sql`` : sql`AND created_at <= ${through}`}
      ${cursor ? sql`AND (created_at,event_id)>(${cursor.createdAt},${cursor.eventId}::uuid)` : sql``}
      ORDER BY created_at ASC,event_id ASC LIMIT ${limit + 1}`);
    if (!Array.isArray(rows) || rows.length > limit + 1) return invalidEvent();
    const keys: SeckillVisitRecoveryCursor[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const next = recoveryCursor(row), previous = keys[keys.length - 1] ?? cursor;
      if ((through !== undefined && next.createdAt > through) || seen.has(next.eventId) || (previous && !later(next, previous))) return invalidEvent();
      seen.add(next.eventId); keys.push(next);
    }
    const selected = keys.slice(0, limit), final = selected[selected.length - 1];
    return Object.freeze({ messages: Object.freeze(selected.map(row => messageFor(row.eventId))),
      next: keys.length > limit && final ? Object.freeze(final) : null });
  });
}

export interface SeckillVisitRecoveryMessage {
  readonly action: 'recoverSeckillVisits';
  readonly through: number;
  readonly after: SeckillVisitRecoveryCursor | null;
}

/** This deployment switch enables a scan only after the target table and role
 * have been commissioned. Direct delivery of committed event IDs is independent. */
export function seckillVisitRecoveryEnabled(env: Env): boolean {
  return Object.getOwnPropertyDescriptor(env, 'SECKILL_VISIT_RECOVERY_ENABLED')?.value === 'true';
}

export function captureSeckillVisitRecoveryMessage(value: unknown): SeckillVisitRecoveryMessage {
  const row = exactObject(value, ['action', 'through', 'after'], invalidEvent);
  if (row.action !== 'recoverSeckillVisits' || !timeValue(row.through)) return invalidEvent();
  const after = row.after === null ? null : recoveryCursor(row.after);
  if (after && after.createdAt > row.through) return invalidEvent();
  return { action: 'recoverSeckillVisits', through: row.through, after };
}

export function createSeckillVisitRecoveryRoot(scheduledAt: number): SeckillVisitRecoveryMessage {
  if (!Number.isSafeInteger(scheduledAt)) return invalidEvent();
  return captureSeckillVisitRecoveryMessage({ action: 'recoverSeckillVisits', through: Math.floor(scheduledAt / 1000), after: null });
}

/** A delivery submits at most 50 opaque event references and one continuation.
 * The page is read without changing pending rows. Ambiguous sends can repeat
 * any part of the page; the event consumer owns idempotence. */
export async function dispatchSeckillVisitRecoveryPage(container: Container, env: Env, value: unknown): Promise<void> {
  if (!seckillVisitRecoveryEnabled(env)) return;
  const message = captureSeckillVisitRecoveryMessage(value);
  if (message.through > currentTime(systemClock)) return invalidEvent();
  const page = await listPendingSeckillVisitPage(container, 50, message.after, message.through);
  const messages: (SeckillVisitMessage | SeckillVisitRecoveryMessage)[] = [...page.messages];
  if (page.next) messages.push({ ...message, after: page.next });
  if (messages.length) await env.ORDER_QUEUE.sendBatch(messages.map(body => ({ body, contentType: 'json' })));
}
