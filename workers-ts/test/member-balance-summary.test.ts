import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { balanceLogs } from '../src/controllers/api/v1/UserFinanceController';
import type { AppVariables, Env } from '../src/env';
import type { Container } from '../src/lib/di';
import { errorHandler } from '../src/middleware/error';
import { memberBalanceReader, memberBalanceState, type MemberMoneyRow, type MemberMoneyPage } from '../../view/common/memberBalance';
import {projectWalletHistoricalInput} from './helpers/walletHistoricalInput';

const totals = { now_money: '17.04', recharge: 1.25, orderStatusSum: 6.01 };
const row: MemberMoneyRow = { id: 9, title: '商品', pm: 0, mark: '', number: '5.10', add_time: '2026/12/01 12:30' };
const page = { count: 1, list: [row] };

async function read(uid: number, rows = [totals]) {
  const execute = vi.fn(async (_statement: SQL) => rows);
  const app = new Hono<{ Variables: AppVariables; Bindings: Env }>();
  app.onError(errorHandler);
  app.get('/api/user/balance', async (c, next) => {
    c.set('uid', uid);
    c.set('container', { db: { execute } } as unknown as Container);
    await next();
  }, balanceLogs);
  const reply = await app.request('/api/user/balance?uid=300&page=2&category=integral');
  return { result: await reply.json(), cache: reply.headers.get('Cache-Control'), execute };
}

describe('authenticated member balance summary', () => {
  it('returns the PHP statistics object with a single owner-bound SQL statement', async () => {
    const { result, cache, execute } = await read(12);
    expect(result).toEqual({ status: 200, msg: 'ok', data: totals });
    expect(cache).toBe('private, no-store');
    expect(execute).toHaveBeenCalledTimes(1);
    const query = new PgDialect().sqlToQuery(execute.mock.calls[0]![0]);
    expect(query.params).toEqual([12]);
    expect(query.sql).toContain('money.uid = member.uid AND money.pm = 1 AND money.status = 1');
    expect(query.sql).toContain("('system_add', 'recharge', 'extract', 'lottery_add', 'newcomer_add', 'level_add')");
    expect(query.sql).toContain('orders.uid = member.uid AND orders.pid >= 0 AND orders.paid = 1');
    expect(query.sql).toContain('orders.is_del = 0 AND orders.refund_status IN (0, 3)');
    expect(query.sql).not.toContain('user_bill');
  });

  it('guards unauthenticated calls before querying and reports an unavailable account', async () => {
    const denied = await read(0);
    expect(denied.result).toMatchObject({ status: 400, data: null });
    expect(denied.execute).not.toHaveBeenCalled();
    expect((await read(12, [])).result).toMatchObject({ status: 400, msg: '数据不存在', data: null });
  });

  it('wires summary and canonical history to their separate registered routes on both views', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const source = (relative: string) => readFileSync(resolve(here, relative), 'utf8');
    expect(source('../src/routes/v1/index.ts')).toMatch(/get\("\/user\/balance", authMiddleware\(\{ force: true \}\), UserFinanceController\.balanceLogs\)/);
    expect(source('../../view/pc-ts/src/api/user.ts')).toContain('request.get("/user/balance")');
    const pc = source('../../view/pc-ts/src/pages/user/BalanceList.vue');
    expect(pc).toContain('summary: apiBalance');
    expect(pc).toContain("'/pc/get_balance_record/' + direction");
    // D282 separates the actual H5 wallet overview and ledger into dedicated
    // narrow owner-only reads. Keep the old H5/PC proof as an exact dated image.
    const mobile = projectWalletHistoricalInput('view/uniapp-ts/src/pages/user/balanceLogs.vue', source('../../view/uniapp-ts/src/pages/user/balanceLogs.vue'));
    expect(mobile).toContain("http.get<MemberBalance>('/user/balance')");
    expect(mobile).toContain("'/v2/user/money_list/' + direction");
    for (const template of [pc, mobile]) {
      for (const key of ['summary.now_money', 'summary.recharge', 'summary.orderStatusSum', '.add_time']) expect(template).toContain(key);
    }
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(settle => { resolve = settle; });
  return { promise, resolve };
}

describe('member balance pages', () => {
  it('loads summary and history independently and retries the same failed page', async () => {
    const state = memberBalanceState();
    const history = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValueOnce({ count: 2, list: [row] })
      .mockResolvedValueOnce({ count: 2, list: [{ ...row, id: 8 }] });
    const reader = memberBalanceReader(state, { summary: async () => totals, history });
    await reader.refresh();
    expect(state).toMatchObject({ summary: totals, page: 0, rows: [], historyError: '余额明细加载失败' });
    await reader.next();
    await reader.next();
    expect(history.mock.calls).toEqual([[0, 1], [0, 1], [0, 2]]);
    expect(state).toMatchObject({ more: false, page: 2, rows: [row, { ...row, id: 8 }] });
  });

  it('keeps ledger rows available when a summary response is missing its statistics', async () => {
    const state = memberBalanceState();
    const reader = memberBalanceReader(state, { summary: async () => [] as unknown as typeof totals, history: async () => page });
    await reader.refresh();
    expect(state).toMatchObject({ summary: null, summaryError: '余额统计加载失败', rows: [row] });
  });

  it('drops obsolete filter pages and clears in-flight account data on logout', async () => {
    const state = memberBalanceState();
    const oldPage = deferred<MemberMoneyPage>();
    const oldSummary = deferred<typeof totals>();
    const history = vi.fn().mockReturnValueOnce(oldPage.promise).mockResolvedValueOnce(page);
    const reader = memberBalanceReader(state, { summary: () => oldSummary.promise, history });
    const initial = reader.refresh();
    await reader.select(1);
    oldPage.resolve({ count: 1, list: [{ ...row, id: 1, pm: 1 }] });
    expect(state.rows).toEqual([row]);
    reader.clear();
    oldSummary.resolve(totals);
    await initial;
    expect(history.mock.calls).toEqual([[0, 1], [1, 1]]);
    expect(state).toEqual(memberBalanceState());
  });
});
