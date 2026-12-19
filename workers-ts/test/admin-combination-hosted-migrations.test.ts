import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Hono } from 'hono';
import { expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { AdminCombinationStatisticsService } from '@/services/admin/AdminCombinationStatisticsService';
import { adminapiRoutes } from '@/routes/adminapi';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';
import { projectLegacyBrowserEntryHistoricalInput as project } from './helpers/legacyBrowserEntryHistoricalInput';

const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(),
  createAdminDatabaseSession: openSession,
}));

const root = resolve(import.meta.dirname, '../..');
const workflow = '.github/workflows/worker-seckill-qr-delivery-pg16.yml';
const source = readFileSync(resolve(root, workflow), 'utf8');

// Use the physical workflow's SQL through the activity catalog, never the ORM's
// complete schema. The hosted PG16 suite owns the later callback migrations.
function activityMigrations(workflowSource: string) {
  const files = [...workflowSource.matchAll(/^ +-f (migrations\/\w+\.sql)(?: \\)?$/gm)].map(match => match[1]);
  const end = files.indexOf('migrations/0032_activity_catalog_legacy_columns.sql');
  expect(end).toBeGreaterThan(0);
  return files.slice(0, end + 1);
}

it('serves all six combination reads on the disposable workflow schema before and after seeding participants', async () => {
  const f = await financeMemoryPostgres([], { namespace: 'public' });
  const external = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected external request'));
  try {
    for (const file of activityMigrations(source)) await f.exec(readFileSync(resolve(root, 'workers-ts', file), 'utf8'));
    await f.exec(`
      INSERT INTO system_role(id,type,level,rules) VALUES(10,1,1,'combination_group.view,combination_statistics.view');
      INSERT INTO system_admin(id,account,pwd,roles,level) VALUES(11,'reports','fixture','10',1);
      INSERT INTO store_combination(id,store_name,people) VALUES(501,'Empty group',2);
    `);
    const container = createContainerFromDb(f.db);
    openSession.mockReturnValue({ container, close: async () => {} });
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use('*', async (c, next) => { c.set('container', container); await next(); });
    app.onError(errorHandler);
    app.route('/adminapi', adminapiRoutes);
    const env = { APP_KEY: crypto.randomUUID() } as Env;
    const { token } = await createToken(11, 'admin', md5('fixture'), env.APP_KEY);
    async function read(path: string) {
      const response = await app.request('/adminapi/' + path, { headers: { Authorization: 'Bearer ' + token } }, env);
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
      return response.json();
    }
    const empty = { count: 0, list: [] };
    for (const [legacy, current, expected] of [
      ['statistics', 'combination-groups/head', { participant_record_count: 0, success_count: 0 }],
      ['combine/list?combination_id=501', 'combination-groups?combination_id=501', empty],
      ['statistics/head/501', 'combination-statistics/501/head', { id: 501, people_count: 0, pay_count: 0 }],
      ['statistics/list/501', 'combination-statistics/501/groups', empty],
      ['statistics/order/501', 'combination-statistics/501/orders', empty],
      ['order_pink/501', 'combination-groups/501/members', null],
    ] as const) {
      const result = await read('marketing/combination/' + legacy);
      expect(result).toEqual(await read('activity/' + current));
      expect(result, legacy).toMatchObject({ status: expected === null ? 404 : 200, data: expected });
    }
    // An empty page still plans the SELECT. Exercise the values as well, with
    // a real leader, a virtual participant and a refunded member in this group.
    await f.exec(`
      INSERT INTO store_pink(id, uid, nickname, avatar, combination_id, product_id, k_id, people,
        member_count, is_refund, is_virtual, price, add_time) VALUES
        (701, 901, 'Group leader', '/leader.png', 501, 601, 0,   3, 2, 0, 0, 12.34, 10),
        (702,   0, 'Virtual', '',               501, 601, 701, 3, 0, 0, 1, 12.34, 11),
        (703, 902, 'Refunded', '',              501, 601, 701, 3, 0, 1, 0, 12.34, 12),
        (704, 903, 'Unrelated', '',             502, 601, 701, 3, 0, 0, 0, 12.34, 13);
    `);
    const leaders = await read('marketing/combination/combine/list?combination_id=501');
    expect(leaders).toEqual(await read('activity/combination-groups?combination_id=501'));
    expect(leaders).toMatchObject({ status: 200, data: { count: 1, list: [
      { id: 701, uid: 901, nickname: 'Group leader', avatar_preview: '/leader.png', is_refund: 0,
        member_count_raw: 2, participant_record_count: 3, active_real_count: 1, virtual_count: 1 },
    ] } });
    const members = await read('marketing/combination/order_pink/701');
    expect(members).toEqual(await read('activity/combination-groups/701/members'));
    expect(members).toMatchObject({ status: 200, data: { group_id: 701, count: 2, list: [
      { pink_id: 702, is_virtual: 1, detail_available: false },
      { pink_id: 701, price: '12.34', is_leader: true, nickname: 'Group leader' },
    ] } });
    expect(external).not.toHaveBeenCalled();
  } finally {
    external.mockRestore();
    openSession.mockReset();
    await f.close();
  }
}, 30_000);

it('restores only the two added migration lines for the exact dated workflow proof', () => {
  const pink = '            -f migrations/0030_order_cart_pink_legacy_columns.sql \\\n';
  const order = '            -f migrations/0021_repository_schema_parity.sql \\\n';
  const previous = project(workflow, source);
  expect(previous).toBe(source.replace(order, '').replace(pink, ''));
  expect(project('./' + workflow, source)).toBe(source);
  for (const drift of [previous, source.replace(order, ''), source.replace(pink, ''), source + '\n',
    source.replace('github-hosted', 'self-hosted'), source.replace('ON_ERROR_STOP=1', 'ON_ERROR_STOP=0')]) {
    expect(() => project(workflow, drift)).toThrow('Combination workflow complete current source differs');
  }
});

it('reproduces the missing leader and order columns on the pinned previous workflow schema', async () => {
  const prior = project(workflow, source);
  const f = await financeMemoryPostgres([], { namespace: 'public' });
  try {
    for (const file of activityMigrations(prior)) await f.exec(readFileSync(resolve(root, 'workers-ts', file), 'utf8'));
    await f.exec("INSERT INTO store_combination(id,store_name,people) VALUES(501,'Original workflow',2)");
    const reports = new AdminCombinationStatisticsService(createContainerFromDb(f.db));
    expect(await reports.globalHead()).toEqual({ participant_record_count: 0, success_count: 0 });
    const missing = (name: string) => ({ cause: { code: '42703', message: expect.stringContaining(name) } });
    await expect(reports.groups(new URLSearchParams('combination_id=501'))).rejects.toMatchObject(missing('p.nickname'));
    await expect(reports.orders(501, new URLSearchParams())).rejects.toMatchObject(missing('o.refund_type'));
  } finally { await f.close(); }
}, 30_000);
