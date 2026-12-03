import { Hono } from 'hono';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { expect, it } from 'vitest';
import type { AppVariables, Env } from '@/env';
import type { Container } from '@/lib/di';
import { user, luckLottery, luckPrize, systemConfig } from '@/models/schema';
import { v2Routes } from '@/routes/v2';
import { errorHandler } from '@/middleware/error';
import { createToken, md5 } from '@/utils/jwt';

async function request(options: {
  id?: number; factor?: number; type?: number | string; form?: string; authenticated?: boolean;
  verified?: boolean; configured?: boolean; gate?: boolean;
} = {}) {
  const { id = 8, factor = 5, type = 5, form = 'wechat', authenticated = true, verified = false, configured = true, gate = true } = options;
  const reads: string[] = [];
  const tx = {
    select() {
      return { from(table: unknown) {
        const rows = table === user ? [{ uid: 12 }] : table === luckLottery
          ? [{ id: 8, factor, type: 1, startTime: 1, endTime: 2147483647, status: 1, isDel: 0, attendsUser: 1 }]
          : table === luckPrize ? [] : table === systemConfig && configured
            ? [{ menuName: 'wechat_appid', value: '"app-example"' }, { menuName: 'wechat_appsecret', value: '"fixture"' }] : [];
        const name = table === user ? 'member' : table === luckLottery ? 'activity' : table === luckPrize ? 'prizes' : 'config';
        reads.push(name);
        return { where() { return this; }, orderBy() { return this; },
          limit() { return Object.assign(Promise.resolve(rows), { for: () => rows }); }, for: () => rows };
      } };
    },
    execute(fragment: SQL) {
      const query = new PgDialect().sqlToQuery(fragment);
      if (query.sql.includes('pg_try_advisory_xact_lock_shared')) return [{ locked: gate }];
      expect(query.sql).toContain('FROM ONLY public.wechat_user');
      expect(query.params).toEqual(['app-example', 12]);
      reads.push('member-follow');
      return verified ? [{ uid: 12 }] : [];
    },
  };
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  const secret = 'draw-fixture';
  const token = (await createToken(12, 'api', md5('fixture'), secret)).token;
  app.use('*', async (c, next) => {
    c.set('container', {
      db: { transaction: (fn: (t: typeof tx) => unknown) => fn(tx) },
      userDao: { findForAuth: async (uid: number) => ({ uid, pwd: 'fixture', status: 1 }) },
    } as unknown as Container);
    await next();
  });
  app.onError(errorHandler);
  app.route('/api/v2', v2Routes);
  const response = await app.request('/api/v2/lottery?uid=51', {
    method: 'POST', headers: { 'Form-type': form, Authorization: authenticated ? token : '' },
    body: JSON.stringify({ id, type, uid: 51, subscribed: true, isWechat: false }),
  }, { APP_KEY: secret } as Env);
  return { reads, status: response.status, body: await response.json(), cache: response.headers.get('Cache-Control') };
}

it('stops the registered WeChat draw before prize selection for an unverified signed owner', async () => {
  for (const type of [5, '5', 1]) {
    const result = await request({ type, form: 'WeChat' });
    expect(result).toMatchObject({ status: 503, cache: 'private, no-store', body: { status: 503, data: null },
      reads: type === 1 ? ['member', 'activity', 'config', 'member-follow'] : ['member', 'config', 'member-follow'] });
  }
  expect(await request({ authenticated: false })).toMatchObject({ reads: [], body: { status: 410000 } });
});

it('uses the submitted invitation factor independently of geometry and refuses unavailable account authority', async () => {
  for (const options of [{ factor: 2 }, { id: 0 }]) {
    expect(await request(options)).toMatchObject({ status: 503, reads: ['member', 'config', 'member-follow'] });
  }
  expect(await request({ configured: false })).toMatchObject({ status: 503, reads: ['member', 'config'] });
  expect(await request({ gate: false })).toMatchObject({ status: 503, reads: ['member'] });
});

it('reaches the normal prize lookup for current followers, other terminals and ordinary factors', async () => {
  for (const form of ['h5', 'routine', 'app', '']) {
    expect(await request({ form })).toMatchObject({ reads: ['member', 'activity', 'prizes'], body: { msg: '该活动奖品配置有误，请联系管理员' } });
  }
  expect(await request({ verified: true })).toMatchObject({ reads: ['member', 'config', 'member-follow', 'activity', 'prizes'] });
  expect(await request({ factor: 2, type: 2 })).toMatchObject({ reads: ['member', 'activity', 'prizes'] });
});
