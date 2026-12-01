import { describe, it, expect } from 'vitest';
import { createLatestResultGate } from '../src/utils/latestResultGate';

describe('catalog view publication', () => {
  it('keeps a newer section/page result when an older response arrives last', () => {
    let context = 'session:1/section:member/page:1/filter:a';
    const gate = createLatestResultGate(() => context);
    const old = gate.begin();
    context = 'session:1/section:welcome/page:2/filter:b';
    const current = gate.begin();
    expect(old.mayPublish()).toBe(false);
    expect(current.mayPublish()).toBe(true);
  });
  it('rejects a filter edit even before the next request starts', () => {
    let context = 'session:1/filter:a';
    const gate = createLatestResultGate(() => context);
    const ticket = gate.begin();
    context = 'session:1/filter:b';
    expect(ticket.mayPublish()).toBe(false);
  });
  it('observed invalidation prevents ABA session/route values reviving a result', () => {
    const gate = createLatestResultGate(() => 'same visible values');
    const ticket = gate.begin();
    gate.invalidate();
    expect(ticket.mayPublish()).toBe(false);
    expect(gate.begin().mayPublish()).toBe(true);
  });
  it('publishes neither unauthenticated nor disposed completion', () => {
    let context: string | null = null;
    const gate = createLatestResultGate(() => context);
    expect(gate.begin().mayPublish()).toBe(false);
    context = 'authenticated';
    const ticket = gate.begin();
    gate.dispose();
    expect(ticket.mayPublish()).toBe(false);
    expect(gate.begin().mayPublish()).toBe(false);
  });
});
