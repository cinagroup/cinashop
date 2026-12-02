import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, uuid, varchar } from 'drizzle-orm/pg-core';

/** Internal receipt candidate. Explicit owner maintenance is required; do not
 * add to the automatic schema bootstrap or the PHP migration manifest. There
 * is no FK to a live activity/user: the admitted successful read is historical,
 * may be consumed after deletion, and includes anonymous UID 0. */
export const seckillVisitEvent = pgTable('seckill_visit_event_v1', {
  eventId: uuid('event_id').primaryKey(),
  uid: integer('uid').notNull(),
  activityId: integer('activity_id').notNull(),
  baseProductId: integer('base_product_id').notNull(),
  createdAt: integer('created_at').notNull(),
  state: varchar('state', { length: 12 }).notNull(),
  processedAt: integer('processed_at'),
  result: varchar('result', { length: 16 }),
}, t => [
  check('sve_v1_key_ck', sql`${t.eventId}::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`),
  check('sve_v1_identity_ck', sql`${t.uid} >= 0 AND ${t.activityId} > 0 AND ${t.baseProductId} > 0 AND ${t.createdAt} > 0`),
  check('sve_v1_state_ck', sql`((${t.state} = 'pending' AND ${t.processedAt} IS NULL AND ${t.result} IS NULL) OR
    (${t.state} = 'processed' AND ${t.processedAt} > 0 AND ${t.result} IN ('inserted', 'incremented', 'throttled'))) IS TRUE`),
  index('sve_v1_pending_idx').on(t.createdAt, t.eventId).where(sql`${t.state} = 'pending'`),
]);
