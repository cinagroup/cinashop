import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { createContainerFromDb, createDbFromConnectionString, type Container } from '../src/lib/di';
import {
  consumeSeckillVisitEvent, createSeckillVisitEvent, dispatchSeckillVisitRecoveryPage,
  listPendingSeckillVisitMessages, listPendingSeckillVisitPage,
  type SeckillVisitMessage, type SeckillVisitRecoveryMessage,
} from '../src/services/activity/SeckillVisitEventService';
import type { SeckillVisitReadReceipt } from '../src/services/activity/SeckillVisitService';

let container: Container;
const at = (seconds: number) => () => seconds;
const identity = (activityId: number, uid = activityId + 100, baseProductId = activityId + 1000) => ({ uid, activityId, baseProductId });

beforeAll(async () => {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
    throw Error('Disposable GitHub-hosted PostgreSQL fixture required.');
  }
  const db = createDbFromConnectionString(
    'postgresql://visit_fixture:visit_fixture@127.0.0.1:5432/cinashop_visit_hosted', 5,
    { searchPath: 'public,pg_temp', applicationName: 'seckill_visit_hosted_fixture' },
  );
  const [actual] = await db.$client`SELECT current_database() AS db, current_user AS role,
    current_setting('server_version_num')::integer / 10000 AS major`;
  if (!actual || actual.db !== 'cinashop_visit_hosted' || actual.role !== 'visit_fixture' || actual.major !== 16) {
    await db.$client.end({ timeout: 5 });
    throw Error('Unexpected visit fixture identity.');
  }
  container = createContainerFromDb(db);
});
afterAll(async () => { if (container) await container.db.$client.end({ timeout: 5 }); });

async function snapshot(receipt: SeckillVisitReadReceipt) {
  const db = container.db.$client;
  const [logs] = await db`SELECT count(*)::int AS count FROM public.store_product_log
    WHERE uid=${receipt.uid} AND product_id=${receipt.baseProductId} AND type='visit' AND visit_num=1`;
  const visits = await db`SELECT trim(type) AS type, cate_id, count, add_time FROM public.store_visit
    WHERE uid=${receipt.uid} AND product_id=${receipt.activityId} AND product_type='seckill' ORDER BY id`;
  return { logs: logs.count, visits };
}

async function state(message: SeckillVisitMessage) {
  const [row] = await container.db.$client`SELECT state,result,processed_at FROM public.seckill_visit_event_v1
    WHERE event_id=${message.eventId}::uuid`;
  return row;
}

describe.sequential('durable default-detail visit events in PostgreSQL 16', () => {
  it('deduplicates competing consumers and retains the actual anonymous identities', async () => {
    const receipt = identity(11, 0), event = await createSeckillVisitEvent(container, receipt, at(100));
    expect(event).toEqual({ action: 'processSeckillVisit', eventId: expect.any(String) });
    expect(await state(event)).toEqual({ state: 'pending', result: null, processed_at: null });
    const results = await Promise.all([
      consumeSeckillVisitEvent(container, event, at(101)),
      consumeSeckillVisitEvent(container, event, at(101)),
    ]);
    expect(results.map(result => result.outcome).sort()).toEqual(['already_processed', 'processed']);
    expect(results.map(result => result.result)).toEqual(['inserted','inserted']);
    expect(await snapshot(receipt)).toEqual({ logs: 1, visits: [{ type: 'view', cate_id: receipt.baseProductId, count: 1, add_time: 101 }] });
    expect(await state(event)).toEqual({ state: 'processed', result: 'inserted', processed_at: 101 });
    expect(await consumeSeckillVisitEvent(container, event, () => { throw Error('Processed events do not read the clock.'); }))
      .toEqual({ outcome: 'already_processed', result: 'inserted' });
  });

  it('serializes independent visits to one aggregate and preserves the strict twenty-second boundary', async () => {
    const receipt = identity(22);
    const a = await createSeckillVisitEvent(container, receipt, at(200));
    const b = await createSeckillVisitEvent(container, receipt, at(200));
    const results = await Promise.all([
      consumeSeckillVisitEvent(container, a, at(201)),
      consumeSeckillVisitEvent(container, b, at(201)),
    ]);
    expect(results.map(item => item.result).sort()).toEqual(['inserted','throttled']);
    const exactlyTwenty = await createSeckillVisitEvent(container, receipt, at(221));
    expect(await consumeSeckillVisitEvent(container, exactlyTwenty, at(221))).toMatchObject({ result: 'throttled' });
    const laterReceipt = { ...receipt, baseProductId: receipt.baseProductId + 1 };
    const later = await createSeckillVisitEvent(container, laterReceipt, at(222));
    expect(await consumeSeckillVisitEvent(container, later, at(222))).toMatchObject({ result: 'incremented' });
    expect(await snapshot(receipt)).toEqual({ logs: 3, visits: [{ type: 'view', cate_id: receipt.baseProductId, count: 2, add_time: 222 }] });
    expect(await snapshot(laterReceipt)).toMatchObject({ logs: 1 });
  });

  it('rolls back the append when an existing aggregate is ambiguous and retries the durable event', async () => {
    const receipt = identity(33), db = container.db.$client;
    const event = await createSeckillVisitEvent(container, receipt, at(300));
    const inserted = await db`INSERT INTO public.store_visit(product_id,product_type,cate_id,type,uid,count,add_time)
      VALUES (${receipt.activityId},'seckill',99,'view',${receipt.uid},2,100),
             (${receipt.activityId},'seckill',98,'view',${receipt.uid},4,100) RETURNING id`;
    const before = await snapshot(receipt);
    await expect(consumeSeckillVisitEvent(container, event, at(302))).rejects.toThrow('重复聚合');
    expect(await snapshot(receipt)).toEqual(before);
    expect(await state(event)).toEqual({ state: 'pending', result: null, processed_at: null });
    await db`DELETE FROM public.store_visit WHERE id=${inserted[1].id}`;
    expect(await consumeSeckillVisitEvent(container, event, at(302))).toMatchObject({ result: 'incremented' });
    expect(await snapshot(receipt)).toEqual({ logs: 1, visits: [{ type: 'view', cate_id: 99, count: 3, add_time: 302 }] });
  });

  it('rolls back both legacy writes when the receipt transition is refused by PostgreSQL', async () => {
    const receipt = identity(44), db = container.db.$client;
    const event = await createSeckillVisitEvent(container, receipt, at(400));
    await db`ALTER TABLE public.seckill_visit_event_v1
      ADD CONSTRAINT visit_fixture_transition_failure CHECK (state <> 'processed') NOT VALID`;
    try {
      await expect(consumeSeckillVisitEvent(container, event, at(401))).rejects.toMatchObject({ cause: { code: '23514' } });
      expect(await snapshot(receipt)).toEqual({ logs: 0, visits: [] });
      expect(await state(event)).toEqual({ state: 'pending', result: null, processed_at: null });
    } finally {
      await db`ALTER TABLE public.seckill_visit_event_v1 DROP CONSTRAINT visit_fixture_transition_failure`;
    }
    expect(await consumeSeckillVisitEvent(container, event, at(402))).toMatchObject({ result: 'inserted' });
    expect(await snapshot(receipt)).toEqual({ logs: 1, visits: [{ type: 'view', cate_id: receipt.baseProductId, count: 1, add_time: 402 }] });
  });

  it('keeps pending references in a stable paginated recovery window and safely repeats queue dispatch', async () => {
    const a = await createSeckillVisitEvent(container, identity(55), at(500));
    const b = await createSeckillVisitEvent(container, identity(56), at(500));
    const late = await createSeckillVisitEvent(container, identity(57), at(501));
    const ordered = [a,b].sort((left,right) => left.eventId.localeCompare(right.eventId));
    expect(await listPendingSeckillVisitMessages(container, 3)).toEqual([...ordered,late]);
    const page = await listPendingSeckillVisitPage(container, 1, null, 500);
    expect(page.messages).toEqual([ordered[0]]);
    expect(page.next).toEqual({ createdAt: 500, eventId: ordered[0].eventId });
    const next = await listPendingSeckillVisitPage(container, 1, page.next, 500);
    expect(next).toEqual({ messages: [ordered[1]], next: null });
    const batches: (SeckillVisitMessage | SeckillVisitRecoveryMessage)[][] = [];
    const env = { SECKILL_VISIT_RECOVERY_ENABLED: 'true', ORDER_QUEUE: {
      sendBatch: async (messages: { body: SeckillVisitMessage | SeckillVisitRecoveryMessage }[]) => {
        batches.push(messages.map(message => message.body));
      },
    } } as unknown as Env;
    const root = { action: 'recoverSeckillVisits', through: 500, after: null };
    await dispatchSeckillVisitRecoveryPage(container, env, root);
    await dispatchSeckillVisitRecoveryPage(container, env, root);
    expect(batches).toEqual([ordered,ordered]);
    for (const event of [...batches[0],late]) await consumeSeckillVisitEvent(container, event, at(502));
    expect(await listPendingSeckillVisitMessages(container)).toEqual([]);
    await dispatchSeckillVisitRecoveryPage(container, env, root);
    expect(batches).toHaveLength(2);
  });

  it('enforces the immutable receipt identity and completed state with the installed trigger', async () => {
    const receipt = identity(66), db = container.db.$client;
    const event = await createSeckillVisitEvent(container, receipt, at(600));
    await expect(db`UPDATE public.seckill_visit_event_v1 SET uid=uid+1 WHERE event_id=${event.eventId}::uuid`)
      .rejects.toMatchObject({ code: '42501' });
    await expect(db`DELETE FROM public.seckill_visit_event_v1 WHERE event_id=${event.eventId}::uuid`)
      .rejects.toMatchObject({ code: '42501' });
    expect(await consumeSeckillVisitEvent(container, event, at(601))).toMatchObject({ result: 'inserted' });
    await expect(db`UPDATE public.seckill_visit_event_v1 SET processed_at=602 WHERE event_id=${event.eventId}::uuid`)
      .rejects.toMatchObject({ code: '42501' });
    expect(await state(event)).toEqual({ state: 'processed', result: 'inserted', processed_at: 601 });
  });
});
