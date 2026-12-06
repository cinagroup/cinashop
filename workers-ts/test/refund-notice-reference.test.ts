import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import type { Container } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { v1Routes } from '@/routes/v1';
import { CustomerRefundReferenceService, customerRefundReference, parseRefundReferenceQuery } from '@/services/order/CustomerRefundReferenceService';
import { createToken, md5 } from '@/utils/jwt';
import { NotFoundException, ValidateException } from '@/utils/errors';
import * as tokenCache from '@/utils/cache';

describe('strict customer refund notice reference read', () => {
  it('accepts only one exact raw business reference, including numeric-looking text without coercion', () => {
    for (const value of ['r123', '00123', 'A_b-1', 'X'.repeat(50)]) expect(parseRefundReferenceQuery('?refund_no=' + value)).toBe(value);
    for (const query of ['', '?', '?refund_no=', '?refund_no=A&uid=1', '?refund_no=A&refund_no=B', '?refund_no=%41',
      '?refund_no=A%0A', '?refund_no=A\n', '?refund_no=A+B', '?refund_no=A.B', '?refund_no=A/B', '?refund_no=A%2FB',
      '?refund_no[]=A', '?refund_no=%E4%B8%80', '?refund_no=' + 'X'.repeat(51), 'refund_no=A', '?REFUND_NO=A'])
      expect(() => parseRefundReferenceQuery(query), query).toThrow(ValidateException);
  });

  it('projects exactly one verified owner/reference/positive refund PK and nothing else; ambiguity is unavailable', () => {
    const row = { id: 8, uid: 11, refundNo: '0007', private: 'fixture-not-returned' };
    expect(customerRefundReference([row], 11, '0007')).toEqual({ version: 1, owner_uid: 11, refund_no: '0007', refund_id: 8 });
    for (const rows of [[], [row,row], [{...row,uid:12}], [{...row,refundNo:'7'}], [{...row,id:0}], [{...row,id:2147483648}]])
      expect(() => customerRefundReference(rows, 11, '0007')).toThrow(NotFoundException);
    expect(() => customerRefundReference([{...row,uid:0}], 0, '0007')).toThrow(NotFoundException);
  });

  it('actual v1 registered read accepts synthetic shopper bearer only, validates raw query and retains privacy on errors', async () => {
    const secret = 'fixture-refund-reference-signing-key', pwd = 'fixture-refund-reference-password';
    const env = { APP_KEY: secret } as Env;
    const token = (await createToken(11, 'api', md5(pwd), secret)).token;
    const foreign = (await createToken(12, 'api', md5(pwd), secret)).token;
    const findForAuth = vi.fn(async (uid: number) => ({ uid, pwd, status: 1, account: 'fixture', nickname: 'fixture',
      avatar: '', phone: '', nowMoney: '0.00', integral: 0, level: 0 }));
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use('*', async (c, next) => { c.set('container', { userDao: { findForAuth } } as unknown as Container); await next(); });
    app.onError(errorHandler); app.route('/api', v1Routes);
    const read = vi.spyOn(CustomerRefundReferenceService.prototype, 'read').mockImplementation(async raw => {
      const reference = parseRefundReferenceQuery(raw);
      if (reference !== 'r123') throw new NotFoundException('退款记录不可用');
      return customerRefundReference([{ id: 8, uid: 11, refundNo: reference }], 11, reference);
    });
    const clear = vi.spyOn(tokenCache, 'clearToken');
    const outbound = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No outbound IO for the portable fixture'));
    async function request(query: string, headers: Record<string,string> = { 'Authori-zation': 'Bearer ' + token }) {
      const response = await app.request('/api/order/refund/reference' + query, { headers }, env);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('pragma')).toBe('no-cache'); expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      return response.json<{status:number;msg:string;data:unknown}>();
    }
    try {
      expect((await request('?refund_no=r123')).data).toEqual({ version:1, owner_uid:11, refund_no:'r123', refund_id:8 });
      expect(read).toHaveBeenCalledWith('?refund_no=r123');
      expect(findForAuth).toHaveBeenCalledWith(11);
      for (const q of ['','?refund_no=r123&uid=12','?refund_no=r123&refund_no=r124','?refund_no=%72123','?refund_no=R123']) {
        const value = await request(q); expect(value.status).not.toBe(200); expect(value.data).toBeNull();
      }
      const before = read.mock.calls.length;
      const invalidHeaders: Record<string,string>[] = [{}, {'Authori-zation':'Bearer invalid'}, {'Authorization':'Bearer '+ 'a'.repeat(8193)+'.b.c'}, {'Authorization':'Bearer '+token,'Authori-zation':'Bearer '+foreign},
        {'Authorization':'Bearer '+token,'Sec-WebSocket-Protocol':'fixture'}, {'Authorization':'Bearer '+token,'Authori-zation':'Bearer '+token}];
      for (const headers of invalidHeaders) {
        const value = await request('?refund_no=r123',headers); expect(value.status).not.toBe(200); expect(value.data).toBeNull();
      }
      expect(read.mock.calls.length).toBe(before); expect(clear).not.toHaveBeenCalled(); expect(outbound).not.toHaveBeenCalled();
      const wrongMethod = await app.request('/api/order/refund/reference?refund_no=r123', { method:'POST',headers:{'Authorization':'Bearer '+token} },env);
      expect(wrongMethod.status).toBe(404); expect(read.mock.calls.length).toBe(before);
    } finally { read.mockRestore(); clear.mockRestore(); outbound.mockRestore(); }
  });
});
