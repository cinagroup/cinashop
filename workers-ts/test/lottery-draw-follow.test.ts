import { Hono } from 'hono';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import type { Container } from '@/lib/di';
import { user, luckLottery, luckPrize, systemConfig } from '@/models/schema';
import { v2Routes } from '@/routes/v2';
import { errorHandler } from '@/middleware/error';
import { createToken, md5 } from '@/utils/jwt';

async function request(options: {
  id?: number; factor?: number; type?: number | string; form?: string; authenticated?: boolean;
  verified?: boolean; configured?: boolean; gate?: boolean; publish?: boolean;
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
      if (options.publish) {
        if (query.sql.startsWith('SET LOCAL')) return [];
        if (query.sql.includes('pg_catalog.has_table_privilege')) return [{ready:true}];
        if (query.sql.includes('FROM ONLY public."user"') && query.sql.includes('md5(pwd)')) return [{uid:12}];
        if (query.sql.includes('FROM ONLY public.lottery_invitation_qr_v1') && query.sql.includes('AS reserved')) return [];
        if (query.sql.includes('INSERT INTO public.lottery_invitation_qr_v1')) return [];
        if (query.sql.includes('FROM ONLY public.lottery_invitation_qr_v1') && query.sql.includes('generation=')) return [{uid:12}];
        if (query.sql.includes('UPDATE ONLY public.lottery_invitation_qr_v1')) return [{uid:12}];
      }
      expect(query.sql).toContain('FROM ONLY public.wechat_user');
      expect(query.params).toEqual(['app-example', 12, expect.stringMatching(/^[0-9a-f]{64}$/u)]);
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
  }, { APP_KEY: secret, ...(options.publish ? {PUBLIC_H5_ORIGIN:'https://fixture.invalid',
    WECHAT_OFFICIAL_CALLBACK_TOKEN:'fixture-token', WECHAT_OFFICIAL_CALLBACK_AES_KEY:'A'.repeat(43)} : {}) } as Env);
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


it('returns the historical private subscribe prompt from a bounded official issuer', async () => {
  const sent: string[] = [];
  const mock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    sent.push(url.pathname);
    expect(init?.redirect).toBe('manual');
    expect(url.origin).toBe('https://api.weixin.qq.com');
    if (url.pathname === '/cgi-bin/token') {
      expect(init?.method).toBe('GET');
      return Response.json({access_token:'local-token',expires_in:7200});
    }
    expect(url.pathname).toBe('/cgi-bin/qrcode/create');
    expect(url.searchParams.get('access_token')).toBe('local-token');
    expect(JSON.parse(String(init?.body))).toEqual({action_name:'QR_STR_SCENE',expire_seconds:2592000,
      action_info:{scene:{scene_str:expect.stringMatching(/^lottery1_[a-f0-9-]{36}$/u)}}});
    return Response.json({ticket:'tmp +*',expire_seconds:600,url:'https://fixture.invalid/unused'});
  });
  try {
    expect(await request({id:0,publish:true})).toMatchObject({status:200,cache:'private, no-store',body:{
      status:200,msg:'请先关注公众号',data:{code:'subscribe',url:'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=tmp+%2B%2A'},
    }});
    expect(sent).toEqual(['/cgi-bin/token','/cgi-bin/qrcode/create']);
  } finally { mock.mockRestore(); }
});
