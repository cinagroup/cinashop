import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env, OrderMessage } from '../src/env';
import worker from '../src/index';
import { prepareOrderQueueDeadLetter } from '../src/services/order/OrderQueueDeadLetterService';
import { consumeSeckillVisitEvent } from '../src/services/activity/SeckillVisitEventService';

vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));
vi.mock('../src/app', () => ({ createApp: () => ({}) }));
vi.mock('../src/lib/di', async importOriginal => ({
  ...await importOriginal<typeof import('../src/lib/di')>(), createContainer: () => ({}),
}));
vi.mock('../src/services/activity/SeckillVisitEventService', async importOriginal => ({
  ...await importOriginal<typeof import('../src/services/activity/SeckillVisitEventService')>(), consumeSeckillVisitEvent: vi.fn(),
}));

const ref = { action: 'processSeckillVisit', eventId: '550e8400-e29b-41d4-a716-446655440000' } as const;
const consume = vi.mocked(consumeSeckillVisitEvent);
const env = { ORDER_DLQ_NAME: 'cinashop-order-dlq' } as Env;

function message(body: unknown, attempts = 1) {
  return { body, attempts, ack: vi.fn(), retry: vi.fn() };
}
function deliver(...messages: ReturnType<typeof message>[]) {
  return worker.queue({ queue: 'cinashop-order', messages } as unknown as MessageBatch<OrderMessage>, env);
}

beforeEach(() => { consume.mockReset(); });

describe('seckill visit delivery through the Worker queue', () => {
  it('acknowledges only after the durable consumer returns', async () => {
    const msg = message(ref);
    consume.mockImplementationOnce(async () => {
      expect(msg.ack).not.toHaveBeenCalled();
      return { outcome: 'processed', result: 'inserted' };
    });
    await deliver(msg);
    expect(consume).toHaveBeenCalledExactlyOnceWith({}, ref);
    expect(msg.ack).toHaveBeenCalledOnce();
    expect(msg.retry).not.toHaveBeenCalled();
  });

  it('retries a failed transaction and processes later deliveries in the same batch', async () => {
    const failed = message(ref, 3), duplicate = message(ref, 4);
    consume.mockRejectedValueOnce(new Error('transaction unavailable'))
      .mockResolvedValueOnce({ outcome: 'already_processed', result: 'inserted' });
    await deliver(failed, duplicate);
    expect(failed.ack).not.toHaveBeenCalled();
    expect(failed.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 120 });
    expect(duplicate.ack).toHaveBeenCalledOnce();
    expect(duplicate.retry).not.toHaveBeenCalled();
  });

  it('allows an exact event reference to be replayed and omits untrusted facts from malformed dead letters', () => {
    expect(prepareOrderQueueDeadLetter(ref)).toEqual({ messageType: ref.action, replayPolicy: 'ALLOW', body: ref, replayMessage: ref });
    for (const body of [{ ...ref, uid: 123 }, { ...ref, eventId: 'wrong' }, { action: ref.action }]) {
      expect(prepareOrderQueueDeadLetter(body)).toEqual({
        messageType: ref.action, replayPolicy: 'BLOCK_UNSUPPORTED', body: { action: ref.action },
      });
    }
  });
});
