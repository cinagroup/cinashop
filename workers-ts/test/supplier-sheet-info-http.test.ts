import { and, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { expressCompany, storeConfig, systemAdmin, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { requiredSupplierPermissions } from '@/services/supplier/SupplierPermissionService';
import { StoreScopedConfigService } from '@/services/store/StoreScopedConfigService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const path = '/supplierapi/order/sheet_info';
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const tokens = new Map<number, string>();
const grants = 'supplier.order.view,supplier.waybill.manage,supplier.config.view';
const input = { store_config_export_open: 1, store_config_export_id: '45', store_config_export_temp_id: 'template-7',
  store_config_export_to_name: '合成发件人', store_config_export_to_tel: '00000', store_config_export_to_address: '测试仓库',
  store_config_export_siid: 'privateFixturePrinter' };
const expected = { id: '45', express_temp_id: 'template-7', to_name: '合成发件人', to_tel: '00000', to_add: '测试仓库' };
const app = new Hono<AppHonoEnv>();
type Reply = { status: number; data: unknown };

describe('Supplier waybill defaults use the registered order route and current tenant', () => {
  let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  let beforeRead: (() => Promise<void>) | undefined;
  let transactions = 0;

  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network access'));
    // There is no job, order, recipient, printer or platform configuration table.
    f = await financeMemoryPostgres([systemAdmin, systemRole, systemMenus, systemSupplier, expressCompany, storeConfig],
      { namespace: 'public' });
    expect(f.isMemory).toBe(true);
    await f.db.insert(systemSupplier).values([{ id: 7, adminId: 71 }, { id: 8, adminId: 81 }]);
    await f.db.insert(systemMenus).values({ id: 31, type: 4, authType: 2, access: 1, methods: 'GET', apiUrl: path });
    const roles = [grants, 'supplier.order.manage,supplier.waybill.manage', 'supplier.config.view,supplier.order.view',
      'supplier.waybill.manage,supplier.config.view', '31', grants, '31,supplier.waybill.manage,supplier.config.view'];
    await f.db.insert(systemRole).values(roles.map((rules, i) => ({ id: i + 72, relationId: i === 5 ? 8 : 7, type: 4, rules })));
    const ids = [71, 72, 73, 74, 75, 76, 77, 78, 81];
    await f.db.insert(systemAdmin).values(ids.map(id => ({
      id, account: 'fixture-' + id, adminType: 4, roles: String(id), level: 1, relationId: id === 81 ? 8 : 7,
    })));
    for (const id of ids) tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
    tokens.set(1, (await createToken(71, 'admin', md5(''), env.APP_KEY)).token);
    tokens.set(2, (await createToken(71, 'supplier', md5('stale'), env.APP_KEY)).token);
    await f.db.insert(expressCompany).values({ id: 45, name: '测试物流', code: 'fixture', isShow: 1, status: 1, account: 'privateFixtureAccount' });
    const writer = new StoreScopedConfigService(createContainerFromDb(f.db));
    await writer.saveSupplierConfig(7, input, 'store_electronic_sheet');
    await writer.saveSupplierConfig(8, { ...input, store_config_export_to_name: '隔离商户' }, 'store_electronic_sheet');
    await f.db.insert(storeConfig).values([0, 1].map(type => ({
      relationId: 7, type, keyName: 'store_config_export_to_name', value: 'privateFixtureStore',
    })));
    const db = new Proxy(f.db, {
      get(target, property, receiver) {
        if (property !== 'transaction') return Reflect.get(target, property, receiver);
        return async (read: Parameters<typeof f.db.transaction>[0]) => {
          await beforeRead?.();
          transactions++;
          return f.db.transaction(async tx => {
            const result = await read(tx);
            const [check] = await tx.execute(sql`SELECT current_setting('transaction_read_only') AS ro,
              current_setting('transaction_isolation') AS level`);
            expect(check).toMatchObject({ ro: 'on', level: 'repeatable read' });
            return result;
          });
        };
      },
    });
    const container = createContainerFromDb(db);
    app.onError(errorHandler);
    app.use('*', async (c, next) => { c.set('container', container); await next(); });
    app.route('/supplierapi', supplierapiRoutes);
  }, 30000);
  afterEach(() => { beforeRead = undefined; expect(fetch).not.toHaveBeenCalled(); });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function request(id = 72, suffix = '', method = 'GET', extra = {}) {
    const headers = new Headers(extra);
    if (id) headers.set('Authorization', 'Bearer ' + tokens.get(id));
    const response = await app.request(path + suffix, { method, headers }, env);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    return response;
  }
  async function read(id = 72, suffix = '', extra = {}) {
    const result = await (await request(id, suffix, 'GET', extra)).json<Reply>();
    expect(JSON.stringify(result)).not.toMatch(/privateFixture|printer|supplier_id|siid|account|store_config/i);
    if (result.status !== 200) {
      expect(result.data).toBeNull();
      expect(JSON.stringify(result)).not.toMatch(/合成发件人|隔离商户|测试仓库|00000|template-7/);
    }
    return result;
  }

  it('reads exactly the five configured fields for the authenticated supplier, including encoded scalars', async () => {
    const before = await f.db.select().from(storeConfig).orderBy(storeConfig.id);
    for (const id of [71, 72, 78]) expect(await read(id)).toEqual({ status: 200, msg: 'ok', data: expected });
    expect((await read(81)).data).toEqual({ ...expected, to_name: '隔离商户' });
    expect(await f.db.select().from(storeConfig).orderBy(storeConfig.id)).toEqual(before);
    const tx = transactions;
    expect(await (await request(72, '', 'HEAD')).text()).toBe('');
    expect(transactions).toBe(tx + 1);
  });

  it('does not turn order menus into grants to issue waybills or read sender information', async () => {
    expect(requiredSupplierPermissions('GET', path)).toEqual(['supplier.order.view', 'supplier.config.view', 'supplier.waybill.manage']);
    const tx = transactions;
    for (const [id, status] of [[0, ApiErrorCode.ERR_LOGIN], [1, ApiErrorCode.ERR_BANNED], [2, ApiErrorCode.ERR_EXPIRED],
      ...[73, 74, 75, 76, 77].map(actor => [actor, ApiErrorCode.ERR_AUTH])]) {
      expect((await read(id)).status, String(id)).toBe(status);
    }
    expect(transactions).toBe(tx);
    expect(await (await request(71, '', 'POST')).json()).toMatchObject({ status: 501, data: null });
  });

  it('never accepts a tenant, order, task, template or body from the caller', async () => {
    const tx = transactions;
    for (const suffix of ['?supplier_id=8', '?id=45', '?order_id=71', '?type=2', '?code=1&code=2', '?%69d=1'])
      expect((await read(72, suffix)).status).toBe(400);
    for (const extra of [{ 'Content-Length': '8' }, { 'Transfer-Encoding': 'chunked' }])
      expect((await read(72, '', extra)).status).toBe(400);
    expect(transactions).toBe(tx);
  });

  it('rechecks the role, tenant and password at snapshot admission', async () => {
    beforeRead = async () => { await f.db.update(systemRole).set({ rules: 'supplier.order.view' }).where(eq(systemRole.id, 72)); };
    try { expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH); }
    finally { await f.db.update(systemRole).set({ rules: grants }).where(eq(systemRole.id, 72)); }
    beforeRead = async () => { await f.db.update(systemAdmin).set({ relationId: 8 }).where(eq(systemAdmin.id, 72)); };
    try { expect((await read()).status).toBe(ApiErrorCode.ERR_BANNED); }
    finally { await f.db.update(systemAdmin).set({ relationId: 7 }).where(eq(systemAdmin.id, 72)); }
    beforeRead = async () => { await f.db.update(systemAdmin).set({ pwd: crypto.randomUUID() }).where(eq(systemAdmin.id, 72)); };
    try { expect((await read()).status).toBe(ApiErrorCode.ERR_EXPIRED); }
    finally { await f.db.update(systemAdmin).set({ pwd: '' }).where(eq(systemAdmin.id, 72)); }
  });

  it('rejects duplicates, missing fields and disabled defaults without borrowing another scope', async () => {
    const [extra] = await f.db.insert(storeConfig).values({ type: 2, relationId: 7,
      keyName: 'store_config_export_to_tel', value: 'privateFixtureDuplicate' }).returning();
    try { expect((await read()).status).toBe(503); }
    finally { await f.db.delete(storeConfig).where(eq(storeConfig.id, extra.id)); }
    for (const [name, value] of [['open', '0'], ['id', '045'], ['id', '2147483648'], ['id', '99'], ['temp_id', ''],
      ['to_name', '"broken'], ['to_address', '{"privateFixture":"x"}'], ['to_tel', '1234'],
      ['to_address', JSON.stringify('{"privateFixture":"x"}')],
      ['to_name', '😀'.repeat(129)], ['to_address', JSON.stringify('x\ny')]]) {
      const key = 'store_config_export_' + name;
      const scope = and(eq(storeConfig.type, 2), eq(storeConfig.relationId, 7), eq(storeConfig.keyName, key));
      await f.db.update(storeConfig).set({ value }).where(scope);
      try { expect((await read()).status, name).toBe(value === '99' ? 404 : 503); }
      finally { await f.db.update(storeConfig).set({ value: JSON.stringify(input[key as keyof typeof input]) }).where(scope); }
    }
    const [missing] = await f.db.delete(storeConfig).where(and(eq(storeConfig.type, 2), eq(storeConfig.relationId, 7),
      eq(storeConfig.keyName, 'store_config_export_to_name'))).returning();
    try { expect((await read()).status).toBe(503); }
    finally { await f.db.insert(storeConfig).values(missing); }
    expect((await read()).data).toEqual(expected);
  });

  it('requires a live carrier and refuses offline, hidden and unnamed carriers', async () => {
    for (const update of [{ status: 0 }, { isShow: 0 }, { code: '' }, { name: ' ' }]) {
      await f.db.update(expressCompany).set(update).where(eq(expressCompany.id, 45));
      try { expect((await read()).status).toBe('status' in update || 'isShow' in update ? 404 : 503); }
      finally { await f.db.update(expressCompany).set({ name: '测试物流', code: 'fixture', isShow: 1, status: 1 }).where(eq(expressCompany.id, 45)); }
    }
  });
});
