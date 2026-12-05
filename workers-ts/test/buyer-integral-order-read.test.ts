import { describe, expect, it } from 'vitest';
import { buyerOrderListQuery, buyerOrderPage } from '../src/services/order/BuyerOrderListQuery';

const parse = (query: string) => buyerOrderListQuery(new URLSearchParams(query));

describe('registered buyer order list parameters', () => {
  it('keeps type-only exchange history distinct from a completed-status-only view', () => {
    expect(parse('type=4')).toMatchObject({ type: 4, status: undefined, page: 1, limit: 10 });
    expect(parse('type=&status=4')).toMatchObject({ type: undefined, status: 4 });
    expect(parse('type=4&status=0')).toMatchObject({ type: 4, status: 0 });
    expect(parse('type=4&status=&refund_type=0')).toMatchObject({ type: 4, status: undefined, refundType: undefined });
  });

  it('retains refund-stage and search constraints beside the lifecycle selection', () => {
    expect(parse('type=4&status=-3&refund_type=2&search=%20order-123%20&page=2&limit=20'))
      .toEqual({ type: 4, status: -3, refundType: 2, search: 'order-123', page: 2, limit: 20 });
  });

  it.each(['type=4&type=0','status=0&status=4','status=1e0','type=0x4','refund_type=9',
    'page=1.5','limit=NaN','page=0','page=99999999999999999'])('rejects ambiguous or invalid %s', query => {
    expect(() => parse(query)).toThrow();
  });

  it('dedicated pagination ignores caller-supplied business scope while bounding the page size', () => {
    expect(buyerOrderPage(new URLSearchParams('uid=1&paid=0&type=0&status=3&page=2&limit=101')))
      .toEqual({ page: 2, limit: 100 });
  });
});
