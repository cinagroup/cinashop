import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import type { Container } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { v1Routes } from '@/routes/v1';
import { CustomerOrderNoticeReferenceService, customerOrderNoticeReference, parseOrderNoticeReferenceQuery, type OrderNoticeDomains } from '@/services/order/CustomerOrderNoticeReferenceService';
import { createToken, md5 } from '@/utils/jwt';
import { NotFoundException, ValidateException } from '@/utils/errors';
import * as tokenCache from '@/utils/cache';

const empty = (): OrderNoticeDomains => ({ orders: [], other: [], recharge: [], integral: [], refund: [] });
const goods = { uid: 11, orderNo: '0007', isDel: 0, isSystemDel: 0 };
const member = { uid: 11, orderNo: '0007', type: 1, paid: 1, isDel: 0 };
describe('strict customer order notice reference read', () => {
  it('accepts one exact business text query, never coerces numeric-looking references or normalizes prefixes', () => {
    for (const reference of ['0007', 'hy123', 'wx123', 'Ab_-1', 'X'.repeat(32)])
      expect(parseOrderNoticeReferenceQuery('?order_no=' + reference)).toBe(reference);
    for (const query of ['', '?', '?order_no=', '?order_no=A&uid=1', '?order_no=A&order_no=B', '?order_no=%41',
      '?order_no=A%0A', '?order_no=A\n', '?order_no=A+B', '?order_no=A.B', '?order_no=A/B', '?order_no=A%2FB',
      '?order_no[]=A', '?order_no=%E4%B8%80', '?order_no=' + 'X'.repeat(33), 'order_no=A', '?order_id=A'])
      expect(() => parseOrderNoticeReferenceQuery(query), query).toThrow(ValidateException);
  });

  it('projects exactly one eligible current owner/business/order domain; membership purchase rows are separate', () => {
    const projected = (domains: OrderNoticeDomains) => customerOrderNoticeReference(domains, 11, '0007');
    const row = { ...goods, private: 'fixture-not-returned' };
    expect(projected({ ...empty(), orders: [row] })).toEqual({ version:1, owner_uid:11, order_no:'0007', kind:'order' });
    for (const type of [0,1]) expect(projected({ ...empty(), other: [{ ...member, type }] }))
      .toEqual({ version:1, owner_uid:11, order_no:'0007', kind:'membership' });
    const cases: OrderNoticeDomains[] = [
      empty(), { ...empty(),orders:[{...goods,uid:12}] }, { ...empty(),orders:[{...goods,orderNo:'7'}] },
      { ...empty(),orders:[{...goods,isDel:1}] }, { ...empty(),orders:[{...goods,isSystemDel:1}] },
      { ...empty(),orders:[goods,goods] }, { ...empty(),other:[member,member] },
      { ...empty(),other:[{...member,isDel:1}] }, { ...empty(),other:[{...member,paid:0}] }, { ...empty(),other:[{...member,type:2}] },
      { ...empty(),orders:[goods],other:[member] }, { ...empty(),orders:[goods],other:[{...member,isDel:1}] },
      { ...empty(),orders:[goods],other:[{...member,type:2}] },
      { ...empty(),recharge:[goods] }, { ...empty(),integral:[goods] }, { ...empty(),refund:[goods] },
      { ...empty(),orders:[goods],recharge:[goods] }, { ...empty(),orders:[goods],integral:[goods] },
      { ...empty(),other:[member],refund:[goods] }, { ...empty(),other:[member],recharge:[goods] },
    ];
    for (const row of cases) expect(() => projected(row)).toThrow(NotFoundException);
    expect(() => customerOrderNoticeReference({ ...empty(), orders: [{...goods,uid:0}] },0,'0007')).toThrow(NotFoundException);
  });

  it('actual v1 registered private read validates raw query and synthetic bearer only; exact domain output and no generic credential or provider effects', async () => {
    const secret = 'fixture-order-reference-signing-key', pwd = 'fixture-order-reference-password';
    const env = { APP_KEY: secret } as Env;
    const token = (await createToken(11, 'api', md5(pwd), secret)).token;
    const foreign = (await createToken(12, 'api', md5(pwd), secret)).token;
    const findForAuth = vi.fn(async (uid: number) => ({ uid, pwd, status:1, account:'fixture', nickname:'fixture',
      avatar:'', phone:'', nowMoney:'0.00', integral:0, level:0 }));
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use('*', async (c, next) => { c.set('container', { userDao: { findForAuth } } as unknown as Container); await next(); });
    app.onError(errorHandler); app.route('/api', v1Routes);
    const read = vi.spyOn(CustomerOrderNoticeReferenceService.prototype, 'read').mockImplementation(async raw => {
      const reference = parseOrderNoticeReferenceQuery(raw);
      if (reference === 'hy-but-goods') return customerOrderNoticeReference({...empty(),orders:[{...goods,orderNo:reference}]},11,reference);
      if (reference === 'wx-but-member') return customerOrderNoticeReference({...empty(),other:[{...member,orderNo:reference}]},11,reference);
      throw new NotFoundException('订单通知不可用');
    });
    const clear = vi.spyOn(tokenCache, 'clearToken');
    const outbound = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No outbound IO for portable fixture'));
    async function request(query: string, headers: Record<string,string> = { 'Authori-zation': 'Bearer '+token }) {
      const response = await app.request('/api/order/notice/reference'+query,{headers},env);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('pragma')).toBe('no-cache');expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      return response.json<{status:number;msg:string;data:unknown}>();
    }
    try {
      expect((await request('?order_no=hy-but-goods')).data).toEqual({version:1,owner_uid:11,order_no:'hy-but-goods',kind:'order'});
      expect((await request('?order_no=wx-but-member',{'Authorization':'Bearer '+token})).data)
        .toEqual({version:1,owner_uid:11,order_no:'wx-but-member',kind:'membership'});
      expect(read).toHaveBeenCalledWith('?order_no=hy-but-goods');expect(findForAuth).toHaveBeenCalledWith(11);
      for (const q of ['', '?order_no=hy-but-goods&uid=12', '?order_no=hy-but-goods&order_no=wx-but-member',
        '?order_no=%68y-but-goods','?order_no=HY-but-goods']) {
        const value=await request(q);expect(value.status).not.toBe(200);expect(value.data).toBeNull();
      }
      const before=read.mock.calls.length;
      const invalidHeaders: Record<string,string>[] = [{}, {'Authori-zation':'Bearer invalid'},
        {'Authorization':'Bearer '+'a'.repeat(8193)+'.b.c'},
        {'Authorization':'Bearer '+token,'Authori-zation':'Bearer '+foreign},
        {'Authorization':'Bearer '+token,'Sec-WebSocket-Protocol':'fixture'},
        {'Authorization':'Bearer '+token,'Authori-zation':'Bearer '+token}];
      for (const headers of invalidHeaders) {
        const value=await request('?order_no=hy-but-goods',headers);expect(value.status).not.toBe(200);expect(value.data).toBeNull();
      }
      expect(read.mock.calls.length).toBe(before);expect(clear).not.toHaveBeenCalled();expect(outbound).not.toHaveBeenCalled();
      const wrongMethod=await app.request('/api/order/notice/reference?order_no=hy-but-goods',{method:'POST',headers:{Authorization:'Bearer '+token}},env);
      expect(wrongMethod.status).toBe(404);expect(read.mock.calls.length).toBe(before);
    } finally { read.mockRestore();clear.mockRestore();outbound.mockRestore(); }
  });
});
