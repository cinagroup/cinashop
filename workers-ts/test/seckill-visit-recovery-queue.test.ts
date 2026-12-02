import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import type { Env, OrderMessage } from '../src/env';
import { createContainer, type Container } from '../src/lib/di';
import { prepareOrderQueueDeadLetter } from '../src/services/order/OrderQueueDeadLetterService';
import { captureSeckillVisitRecoveryMessage, createSeckillVisitRecoveryRoot } from '../src/services/activity/SeckillVisitEventService';

vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));
vi.mock('../src/app', () => ({ createApp: () => ({}) }));
vi.mock('../src/lib/di', async importOriginal => ({
  ...await importOriginal<typeof import('../src/lib/di')>(), createContainer: vi.fn(),
}));

const scheduledAt = 1_750_000_000_000, cutoff = scheduledAt / 1000;
const root = createSeckillVisitRecoveryRoot(scheduledAt);
const id = (n: number) => '550e8400-e29b-41d4-a716-' + n.toString(16).padStart(12, '0');

function fixture(enabled?: string) {
  const send = vi.fn(async (_body: OrderMessage, _options?: unknown) => {});
  const sendBatch = vi.fn(async (_batch: { body: OrderMessage }[]) => {});
  const env = {
    ORDER_QUEUE: { send, sendBatch }, ORDER_DLQ_NAME: 'shop-dlq',
    ...(enabled === undefined ? {} : { SECKILL_VISIT_RECOVERY_ENABLED: enabled }),
  } as unknown as Env;
  const rows = Array.from({ length: 55 }, (_, i) => ({ createdAt: cutoff, eventId: id(i + 1), state: 'pending' }));
  rows.push({ createdAt: cutoff + 1, eventId: id(56), state: 'pending' });
  rows.push({ createdAt: cutoff, eventId: id(57), state: 'processed' });
  let inTx = false;
  const tx = drizzle(async (query, params) => {
    expect(inTx).toBe(true);
    if (query.startsWith('SET ')) {
      expect(query).not.toContain('READ WRITE');
      return { rows: [] };
    }
    expect(query).toContain("FROM ONLY public.seckill_visit_event_v1 WHERE state='pending'");
    expect(query).toContain('AND created_at <= $1');
    expect(query).toMatch(/ORDER BY created_at ASC,event_id ASC LIMIT \$[24]/);
    const after = params.length === 4;
    if (after) expect(query).toContain('(created_at,event_id)>($2,$3::uuid)');
    const result = rows.filter(row => row.state === 'pending' && row.createdAt <= Number(params[0])
      && (!after || row.createdAt > Number(params[1]) || (row.createdAt === Number(params[1]) && row.eventId > String(params[2]))))
      .slice(0, Number(params.at(-1))).map(({ createdAt,eventId }) => ({ createdAt, eventId }));
    return { rows: result as unknown as unknown[][] };
  });
  const transaction = vi.fn(async (work: (db: typeof tx) => Promise<unknown>) => {
    inTx = true;
    try { return await work(tx); } finally { inTx = false; }
  });
  vi.mocked(createContainer).mockReturnValue({ db: { transaction } } as unknown as Container);
  const cron = async (expression: string) => {
    const waitUntil = vi.fn<(promise: Promise<unknown>) => void>();
    await worker.scheduled({ scheduledTime: scheduledAt, cron: expression } as ScheduledController, env,
      { waitUntil } as unknown as ExecutionContext);
    await Promise.all(waitUntil.mock.calls.map(call => call[0]));
    return send.mock.calls.map(call => call[0]).filter(body => body.action === 'recoverSeckillVisits');
  };
  const deliver = async (body: unknown) => {
    const message = { body, attempts: 3, ack: vi.fn(), retry: vi.fn() };
    await worker.queue({ queue: 'shop-orders', messages: [message] } as unknown as MessageBatch<OrderMessage>, env);
    return message;
  };
  return { sendBatch, cron, deliver, transaction, inTransaction: () => inTx };
}

describe('seckill pending visit recovery through Worker cron and queue', () => {
  it('requires the deployment switch for both the scheduled root and queued scan', async () => {
    for (const flag of [undefined, 'false', '1']) {
      const f = fixture(flag);
      expect(await f.cron('*/5 * * * *')).toEqual([]);
      f.sendBatch.mockClear();
      const forged = await f.deliver({ ...root, SECKILL_VISIT_RECOVERY_ENABLED: 'true' });
      expect(forged.ack).toHaveBeenCalledOnce();
      expect(f.transaction).not.toHaveBeenCalled();
      expect(f.sendBatch).not.toHaveBeenCalled();
    }
  });

  it('dispatches only the five-minute root, then scans by the same fixed upper bound and a strictly advancing cursor', async () => {
    const f = fixture('true');
    expect(await f.cron('* * * * *')).toEqual([]);
    expect(await f.cron('unexpected')).toEqual([]);
    expect(await f.cron('*/5 * * * *')).toEqual([root]);
    expect(f.transaction).not.toHaveBeenCalled();
    f.sendBatch.mockClear().mockImplementation(async () => { expect(f.inTransaction()).toBe(false); });
    expect((await f.deliver(root)).ack).toHaveBeenCalledOnce();
    const first = f.sendBatch.mock.calls[0]![0].map(entry => entry.body);
    expect(first.slice(0, 50)).toEqual(Array.from({length:50}, (_,i) => ({action:'processSeckillVisit',eventId:id(i+1)})));
    const next = { ...root, after: { createdAt: cutoff, eventId: id(50) } };
    expect(first.slice(50)).toEqual([next]);
    // Events 1..50 all remain pending, including a repeatedly failing oldest event.
    expect((await f.deliver(next)).ack).toHaveBeenCalledOnce();
    expect(f.sendBatch.mock.calls[1]![0].map(entry=>entry.body)).toEqual(
      Array.from({length:5}, (_,i)=>({action:'processSeckillVisit',eventId:id(i+51)})));
    expect((await f.deliver({ ...root, after: { createdAt: cutoff, eventId: id(55) } })).ack).toHaveBeenCalledOnce();
    expect(f.sendBatch).toHaveBeenCalledTimes(2);
  });

  it('retries an uncertain send and may safely resubmit the identical page of event IDs and continuation', async () => {
    const f = fixture('true');
    f.sendBatch.mockRejectedValueOnce(new Error('queue response unavailable'));
    const failed = await f.deliver(root);
    expect(failed.ack).not.toHaveBeenCalled();
    expect(failed.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 120 });
    expect((await f.deliver(root)).ack).toHaveBeenCalledOnce();
    expect(f.sendBatch.mock.calls[1]).toEqual(f.sendBatch.mock.calls[0]);
  });

  it('rejects malformed or future scans before SQL; archives only a validated replay address', async () => {
    const f = fixture('true');
    const page = { ...root, after:{createdAt:cutoff-1,eventId:id(5)} };
    expect(prepareOrderQueueDeadLetter(page)).toEqual({ messageType:root.action,replayPolicy:'ALLOW',body:page,replayMessage:page });
    for (const body of [{ ...root, uid:77 }, { ...page, after:{ ...page.after, createdAt:cutoff+1 } },
      { ...page, after:{ ...page.after, activityId:88 } }, { ...root, through:0 }]) {
      expect(() => captureSeckillVisitRecoveryMessage(body)).toThrow();
      expect(prepareOrderQueueDeadLetter(body)).toEqual({ messageType:root.action,replayPolicy:'BLOCK_UNSUPPORTED',body:{action:root.action} });
      expect((await f.deliver(body)).retry).toHaveBeenCalledOnce();
    }
    expect((await f.deliver({ ...root, through:Math.floor(Date.now()/1000)+120 })).retry).toHaveBeenCalledOnce();
    expect(f.transaction).not.toHaveBeenCalled();
  });
});
