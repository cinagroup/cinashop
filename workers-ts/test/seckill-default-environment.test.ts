import { createHmac } from 'node:crypto';
import { Hono } from 'hono';
import { getTableColumns } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import { seckillDetail } from '../src/controllers/api/v1/UserActivityController';
import { storeSeckill } from '../src/models/schema/activity';
import { systemAttachment } from '../src/models/schema/attachment';

// Hono, ActivityService, withTx, all DAOs, the detail-design reader, media
// admission and signing execute unchanged. Only database transport/results
// are synthetic. No PostgreSQL, R2 or provider request is made by this fixture.
type Query = { sql: string; params: unknown[] };
function orderedRow(columns: Record<string, { name: string }>, row: Record<string, unknown>) {
  return Object.values(columns).map(column => {
    if (!Object.hasOwn(row, column.name)) throw new Error(`Missing fixture column: ${column.name}`);
    return row[column.name];
  });
}

function fixture(options: { appKey?: string; foreignCover?: boolean } = {}) {
  const queries: Query[] = [], events: string[] = [];
  let insideTransaction = false;
  const activity = {
    id: 20, activity_id: 0, type: 0, product_id: 70, product_type: 0, relation_id: 0,
    time_id: '8', store_name: '秒杀商品', image: '/api/assets/61', images: '["/api/assets/62"]',
    info: '公开简介', price: '6.25', ot_price: '10.00', cost: '2.00', give_integral: '0.00',
    num: 1, quota: 9, quota_show: 10, stock: 9, sales: 1, unit_name: '件', postage: '0.00',
    description: null, is_postage: 0, is_hot: 0, is_del: 0, is_show: 1, temp_id: 0,
    weight: '0.00', volume: '0.00', once_num: 1, is_support_refund: 1, delivery_type: '1',
    freight: 2, custom_form: null, system_form_id: 0, store_label_id: '', ensure_id: '', specs: '[]',
    start_time: null, stop_time: null, status: 1, sort: 0, add_time: 1,
  };
  const attachment = (id: number) => {
    const foreign = id === 61 && options.foreignCover;
    return { att_id: id, type: foreign ? 4 : 1, file_type: 1, relation_id: foreign ? 8 : 0,
      name: foreign ? 'attachments/supplier/8/cover.png' : `attachments/admin/1/environment-${id}.png`,
      att_dir: `/api/assets/${id}`, satt_dir: '', att_size: '12', att_type: 'image/png',
      pid: 0, time: 1, image_type: 8, module_type: 1, real_name: '', scan_token: '' };
  };
  const tx = drizzle(async (sql, params) => {
    expect(insideTransaction, 'Database read escaped the synthetic transaction').toBe(true);
    queries.push({ sql, params });
    if (/^SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY$/i.test(sql)) {
      events.push('repeatable-read-only'); return { rows: [] };
    }
    if (sql.includes("set_config('statement_timeout'")) return { rows: [] };
    if (/from "store_seckill"/i.test(sql)) {
      events.push('activity'); return { rows: [orderedRow(getTableColumns(storeSeckill), activity)] };
    }
    if (/from "store_product"/i.test(sql)) {
      if (/^select "id" from/i.test(sql)) return { rows: [[70]] };
      return { rows: [[70, 0, 0, '', '[]']] };
    }
    if (/from "store_seckill_time"/i.test(sql)) return { rows: [[8, 1, '00:00', '24:00']] };
    if (/from "system_dise"/i.test(sql)) return { rows: [] };
    if (/from "store_product_relation"/i.test(sql)) return { rows: [] };
    if (/from "store_product_reply"/i.test(sql)) {
      return { rows: /^select COUNT\(\*\)::int/i.test(sql) ? [[0, 0, 0, 0, 0, 0]] : [] };
    }
    if (/from "store_product_description"/i.test(sql)) return { rows: [['<p>公开正文</p>']] };
    if (/from "store_order"/i.test(sql)) { events.push('buy-count'); return { rows: [['0']] }; }
    if (/from "user_relation"/i.test(sql)) { events.push('collection'); return { rows: [] }; }
    if (/from "system_attachment"/i.test(sql)) {
      events.push('attachment-admission');
      return { rows: [61, 62].filter(id => params.includes(id))
        .map(id => orderedRow(getTableColumns(systemAttachment), attachment(id))) };
    }
    throw new Error(`Unexpected synthetic query: ${sql}`);
  });
  const transaction = vi.fn(async (work: (db: unknown) => Promise<unknown>) => {
    expect(insideTransaction).toBe(false);
    insideTransaction = true; events.push('transaction-enter');
    try { return await work(tx); }
    finally { insideTransaction = false; events.push('transaction-exit'); }
  });
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => {
    c.set('container', { db: { transaction } } as never); c.set('uid', 0); await next();
  });
  app.onError((error, c) => c.json({ status: 400, msg: error.message, data: null }));
  app.get('/api/seckill/detail/:id/:time?', seckillDetail);
  return { queries, events, transaction,
    request: () => app.request('/api/seckill/detail/20?uid=99&APP_KEY=query-cannot-select-key', undefined,
      { ...(options.appKey === undefined ? {} : { APP_KEY: options.appKey }) } as Env) };
}

afterEach(() => vi.restoreAllMocks());

function expectSigned(value: string, id: number, key: string) {
  const url = new URL(value, 'https://fixture.invalid');
  expect(url.pathname).toBe(`/api/assets/${id}`);
  expect([...url.searchParams.keys()].sort()).toEqual(['expires', 'signature']);
  const expires = Number(url.searchParams.get('expires'));
  expect(expires).toBeGreaterThan(Math.floor(Date.now() / 1000));
  expect(expires).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 900);
  const message = `GET\n/api/assets/${id}\n${expires}`;
  expect(url.searchParams.get('signature')).toBe(createHmac('sha256', key).update(message).digest('base64url'));
  expect(url.searchParams.get('signature')).not.toBe(createHmac('sha256', 'query-cannot-select-key').update(message).digest('base64url'));
}

describe('default seckill detail environment reaches real media rendering', () => {
  it.each(['fixture-seckill-app-key-a', 'fixture-seckill-app-key-b'])(
    'signs admitted cover and gallery with the actual request binding %s', async appKey => {
      const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Media must not fetch a provider'));
      const f = fixture({ appKey }), response = await f.request();
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
      const body = await response.json<{ status: number; data: { id: number; image: string; images: string[] } }>();
      expect(body, JSON.stringify(body)).toMatchObject({ status: 200, data: { id: 20, buy_num: 0, userCollect: false } });
      expectSigned(body.data.image, 61, appKey);
      expect(body.data.images).toHaveLength(1); expectSigned(body.data.images[0], 62, appKey);
      expect(f.transaction).toHaveBeenCalledTimes(1);
      expect(f.events.indexOf('repeatable-read-only')).toBeLessThan(f.events.indexOf('activity'));
      expect(f.events.indexOf('attachment-admission')).toBeLessThan(f.events.indexOf('transaction-exit'));
      expect(f.events.indexOf('attachment-admission')).toBeLessThan(f.events.indexOf('buy-count'));
      expect(f.events.indexOf('buy-count')).toBeLessThan(f.events.indexOf('transaction-exit'));
      expect(f.events.indexOf('collection')).toBeLessThan(f.events.indexOf('transaction-exit'));
      expect(f.events.at(-1)).toBe('transaction-exit');
      expect(f.queries.filter(query => /from "system_attachment"/i.test(query.sql))).toHaveLength(1);
      expect(f.queries.find(query => /from "store_order"/i.test(query.sql))!.params).toEqual([0, 1, 20, 0, -1, 1, 0, 0]);
      expect(f.queries.some(query => /^\s*(?:insert|update|delete)\b/i.test(query.sql))).toBe(false);
      expect(network).not.toHaveBeenCalled();
    },
  );

  it('rejects an admitted private asset when the request has no signing binding', async () => {
    const f = fixture(), response = await f.request();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ status: 400, msg: 'APP_KEY未配置', data: null });
    expect(f.events).toContain('attachment-admission');
    expect(f.events.at(-1)).toBe('transaction-exit');
  });

  it('does not sign a foreign owner cover even with a usable binding', async () => {
    const appKey = 'fixture-seckill-app-key-a', f = fixture({ appKey, foreignCover: true });
    const response = await f.request();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await response.json<{ status: number; data: { image: string; images: string[] } }>();
    expect(body, JSON.stringify(body)).toMatchObject({ status: 200, data: { image: '' } });
    expectSigned(body.data.images[0], 62, appKey);
  });
});
