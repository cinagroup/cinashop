import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it, vi } from 'vitest';
import { combinationDetailCode, seckillDetailCode } from '../src/controllers/api/v1/ActivityJoinController';
import type { AppVariables, Env } from '../src/env';
import type { Container } from '../src/lib/di';
import { createQrSvgDataUrl } from '../src/services/user/MembershipScanService';
import { ApiException } from '../src/utils/errors';

function fixture(origin: string, uid: number, visible = true) {
  const db = drizzle(async (query, params) => {
    expect(query).toMatch(/from "(?:store_seckill|store_combination)"/);
    expect(params).toEqual([20, 1, 1, 0, 1]);
    return { rows: visible ? [[20]] : [] };
  });
  const get = vi.fn(async (key: string) => {
    expect(key).toBe('cfg_site_url');
    return origin;
  });
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => {
    c.set('container', { db } as unknown as Container);
    c.set('uid', uid);
    await next();
  });
  app.onError((err, c) => c.json({ status: err instanceof ApiException ? err.code : 500, msg: err.message }));
  app.get('/api/seckill/detail_code/:id', seckillDetailCode);
  app.get('/api/combination/detail_code/:id', combinationDetailCode);
  return {
    get,
    request: (url: string, headers?: Record<string, string>) => app.request(url, { headers }, { CONFIG_KV: { get } } as unknown as Env),
  };
}

describe('H5 seckill detail-code HTTP response', () => {
  it('encodes both empty defaults and uses the configured site with the request transport', async () => {
    const f = fixture('http://shop.example/store', 0);
    const result = await f.request('https://worker.example/api/seckill/detail_code/20?uid=91&spid=91',
      { 'Form-type': 'WeChat', 'X-Forwarded-Proto': 'http' });
    expect(result.headers.get('cache-control')).toBe('private, no-store');
    expect(await result.json()).toEqual({ status: 200, msg: 'ok', data: {
      code_base: createQrSvgDataUrl('https://shop.example/store/pages/activity/goods_details/index?type=1&id=20&spid=0&time=&status='),
    } });
  });

  it('uses the final scalar query value, preserves its contents, and binds the sharer to the authenticated UID', async () => {
    const f = fixture('https://shop.example', 11);
    const result = await f.request('http://worker.example/api/seckill/detail_code/20?time=09&time=10%3A00&status=0&uid=8',
      { 'X-Forwarded-Proto': 'https' });
    expect(await result.json()).toMatchObject({ status: 200, data: {
      code_base: createQrSvgDataUrl('http://shop.example/pages/activity/goods_details/index?type=1&id=20&spid=11&time=10%3A00&status=0'),
    } });
  });

  it.each(['time%5B%5D=08', 'status%5Bcurrent%5D=1', '%20time=9', 'status=%00', 'time=' + 'x'.repeat(65),
    'status=' + 'x'.repeat(33)])('rejects unsupported display input without returning a partial QR (%s)', async query => {
    const result = await fixture('https://shop.example', 0).request('https://worker.example/api/seckill/detail_code/20?' + query);
    expect(await result.json()).toEqual({ status: 400, msg: '秒杀二维码展示参数无效' });
  });

  it('requires a visible activity before loading the site and generating a code', async () => {
    const f = fixture('https://shop.example', 11, false);
    expect(await (await f.request('https://worker.example/api/seckill/detail_code/20')).json()).toMatchObject({ status: 404 });
    expect(f.get).not.toHaveBeenCalled();
  });

  it('does not encode configured credentials', async () => {
    const f = fixture('https://user:password@shop.example', 11);
    expect(await (await f.request('https://worker.example/api/seckill/detail_code/20')).json())
      .toEqual({ status: 400, msg: '秒杀二维码站点地址无效' });
  });

  it('keeps the combination destination and its configured scheme independent', async () => {
    const f = fixture('http://shop.example', 11);
    const result = await f.request('https://worker.example/api/combination/detail_code/20?time=10');
    expect(await result.json()).toMatchObject({ status: 200, data: {
      code_base: createQrSvgDataUrl('http://shop.example/pages/activity/goods_details/index?type=3&id=20&spid=11'),
    } });
  });
});
