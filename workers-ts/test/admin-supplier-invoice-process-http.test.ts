import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { INVOICE_EVIDENCE_SQL } from '@/migrations/invoiceEvidence';
import { storeOrder, storeOrderCartInfo, storeOrderInvoice, storeOrderRefund, storeOrderStatus,
  systemMenus, systemRole, systemSupplier, user } from '@/models/schema';
import { storeOrderInvoiceEvidence as evidence } from '@/models/schema/invoice_evidence';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/supplier/order/invoice';
const info = base + '_order_info/', set = base + '/set/';
const direct = 'supplier_invoice.manage', manage = 'invoice.manage', both = direct + ',' + manage;
const other = both + ',order.view', numeric = '1900032666';
type Result = { status: number; msg: string; data: { processing?: { revision: string } } };

describe('platform supplier invoice processing', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external calls'));
    f = await adminLegacyHttp([storeOrder, storeOrderInvoice, storeOrderCartInfo, storeOrderRefund,
      storeOrderStatus, user, systemSupplier], [both, other, direct, manage, 'invoice.view', numeric + ',' + manage]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values({ id: Number(numeric), authType: 2, apiUrl: set + '101',
      uniqueAuth: direct, methods: 'POST' });
    await f.db.insert(systemSupplier).values([{ id: 7, supplierName: '甲', isShow: 1 }, { id: 8, supplierName: '乙', isShow: 1 }]);
    await f.db.insert(user).values({ uid: 11, nickname: '样本' });
    await f.exec(INVOICE_EVIDENCE_SQL);
  }, 30000);
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function seed(id: number, pid = 0) {
    await f.db.insert(storeOrder).values({ id, orderId: 'sample-' + id, uid: 11, supplierId: 7, paid: 1, pid,
      shippingType: 1, payType: 'yue', payPrice: '9.95', totalPrice: '9.95', totalNum: 1 });
    await f.db.insert(storeOrderCartInfo).values({ id, oid: id, uid: 11, cartId: String(200 + id),
      productId: 991, cartNum: 1, type: 2, relationId: 7, cartInfo: JSON.stringify({
        productInfo: { id: 991, supplier_id: 7, store_name: '样本商品', attrInfo: { price: '9.95', suk: '蓝' } },
      }) });
    await f.db.insert(storeOrderInvoice).values({ id: 100 + id, uid: 11, orderId: id, invoiceId: 200 + id,
      isPay: 1, invoiceAmount: '9.95', bank: 'private-bank', email: 'private@example.invalid' });
  }
  async function call(path: string, role = both, body?: unknown, headers?: Record<string, string>) {
    const res = await f.request(path, role, body === undefined ? 'GET' : 'POST',
      typeof body === 'string' ? body : JSON.stringify(body), headers);
    expect(res.headers.get('cache-control')).toContain('private, no-store');
    return res.json<Result>();
  }
  async function form(id: number, role = both) {
    const result = await call(info + id + '?supplier_id=7', role);
    expect(result).toMatchObject({ status: 200, data: { processing: { action: set + id, method: 'POST',
      supplier_id: 7, expected_amount: '9.95', requires_request_id: true, revision: expect.stringMatching(/^[a-f0-9]{64}$/) } } });
    expect(JSON.stringify(result)).not.toMatch(/private-bank|private@example/);
    return { supplier_id: 7, is_invoice: 1, invoice_number: '87654321', remark: '录入', request_id: crypto.randomUUID(),
      revision: result.data.processing!.revision };
  }
  async function state(id: number) {
    return {
      rows: await f.db.select().from(storeOrderInvoice).where(eq(storeOrderInvoice.id, id)),
      evidence: await f.db.select().from(evidence).where(eq(evidence.invoiceId, id)).orderBy(evidence.kind),
      receipts: await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, id - 100)),
    };
  }

  it('requires both grants, a named supplier and the original administrator', async () => {
    await seed(1);
    expect(requiredAdminPermission('POST', set + '101')).toBe(direct);
    for (const verb of ['GET', 'HEAD', 'PUT', 'DELETE']) expect(requiredAdminPermission(verb, set + '101')).toBeNull();
    expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).not.toContain(direct);
    const before = await state(101);
    const body = await form(101);
    for (const role of [manage, 'invoice.view', numeric + ',' + manage]) {
      expect((await call(info + '101?supplier_id=7', role)).data).not.toHaveProperty('processing');
      expect((await call(set + '101', role, body)).status).toBe(ApiErrorCode.ERR_AUTH);
    }
    expect((await call(info + '101')).data).not.toHaveProperty('processing');
    expect((await call(set + '101', direct, body)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(set + '101', other, body)).status).toBe(400);
    expect((await call(set + '101', both, { ...body, supplier_id: 8 })).status).toBe(404);
    for (const change of [{ supplier_id: '7' }, { supplier_id: undefined }, { supplier_id: 0 },
      { invoice_amount: '1.00' }, { request_id: 'x' }, { is_invoice: 0 }, { revision: 'a'.repeat(64) }])
      expect((await call(set + '101', both, { ...body, ...change })).status).toBe(400);
    expect((await call(set + '101', both, '{"supplier_id":7,' + JSON.stringify(body).slice(1))).status).toBe(400);
    expect((await call(set + '101', both, body, { 'X-Supplier-Id': '7' })).status).toBe(400);
    expect((await call(set + '101?supplier_id=7', both, body)).status).toBe(400);
    expect(await state(101)).toEqual(before);
  });

  it('commits once and isolates the scoped receipt from ordinary processing and changed submissions', async () => {
    await seed(2);
    const body = await form(102);
    const receipt = { id: 102, order_db_id: 2, supplier_id: 7, request_id: body.request_id, receipt_is_invoice: 1, committed: true };
    expect(await call(set + '102', both, body)).toEqual({ status: 200, msg: 'ok', data: { ...receipt, idempotent: false } });
    const saved = await state(102);
    expect(saved.rows[0]).toMatchObject({ isInvoice: 1, invoiceNumber: body.invoice_number, remark: body.remark, invoiceAmount: '9.95' });
    expect(saved.receipts).toHaveLength(1);
    expect((await call(set + '102', both, body)).data).toEqual({ ...receipt, idempotent: true });
    expect((await call(set + '102', both, { ...body, remark: '' })).status).toBe(400);
    const { supplier_id, ...ordinary } = body;
    expect((await call('/adminapi/order/invoice/set/102', both, ordinary)).status).toBe(400);
    await f.exec('UPDATE store_order_cart_info SET relation_id=8 WHERE oid=2');
    expect((await call(set + '102', both, body)).status).toBe(404);
    expect(await state(102)).toEqual(saved);
  });

  it('rejects stale ownership, cart or split root and a new pending refund', async () => {
    await f.db.insert(storeOrder).values({ id: 30, orderId: 'root', uid: 11, pid: -1, paid: 1,
      payType: 'yue', supplierAllocationStatus: 2, payPrice: '9.95' });
    await seed(3, 30);
    const before = await state(103);
    for (const sql of ['UPDATE store_order SET mark=mark WHERE id=30',
      'UPDATE system_supplier SET is_show=0 WHERE id=7; UPDATE system_supplier SET is_show=1 WHERE id=7',
      'UPDATE store_order_cart_info SET cart_info=cart_info WHERE oid=3']) {
      const body = await form(103);
      await f.exec(sql);
      expect((await form(103)).revision, sql).not.toBe(body.revision);
      expect((await call(set + '103', both, body)).status, sql).toBe(400);
    }
    const body = await form(103);
    await f.db.insert(storeOrderRefund).values({ id: 1, storeOrderId: 3, uid: 11, supplierId: 7, refundType: 0, refundPrice: '9.95' });
    expect((await call(info + '103?supplier_id=7')).data).not.toHaveProperty('processing');
    expect((await call(set + '103', both, body)).status).toBe(400);
    expect(await state(103)).toEqual(before);
  });

  it('rolls back the invoice, evidence and receipt when an audit trigger changes the application', async () => {
    await seed(4);
    const before = await state(104);
    const body = await form(104);
    await f.exec(`CREATE FUNCTION mutate_issued() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE store_order_invoice SET remark='unexpected' WHERE id=104; RETURN NEW; END $$;
      CREATE TRIGGER fixture_changed AFTER INSERT ON store_order_status FOR EACH ROW WHEN (NEW.oid=4)
        EXECUTE FUNCTION mutate_issued();`);
    expect(await call(set + '104', both, body)).toMatchObject({ status: 400, msg: '供应商发票处理结果与回执不一致' });
    expect(await state(104)).toEqual(before);
  });

  it('preserves read access for unassigned snapshots but never grants a write', async () => {
    await seed(6);
    const body = await form(106);
    await f.exec('UPDATE store_order_cart_info SET type=0, relation_id=0 WHERE oid=6');
    const read = await call(info + '106?supplier_id=7');
    expect(read).toMatchObject({ status: 200, data: { invoice_id: 106, supplier_id: 7 } });
    expect(read.data).not.toHaveProperty('processing');
    expect((await call(set + '106', both, body)).status).toBe(404);
    expect((await state(106)).receipts).toHaveLength(0);
  });

  it('records rejection for a split leaf without writing to the root or sibling', async () => {
    await f.db.insert(storeOrder).values({ id: 70, orderId: 'root70', uid: 11, pid: -1, paid: 1,
      payType: 'yue', supplierAllocationStatus: 2, payPrice: '19.90' });
    await seed(7, 70);
    await seed(8, 70);
    const before = await state(108);
    const body = { ...await form(107), is_invoice: -1, invoice_number: '', remark: '凭证待补' };
    expect(await call(set + '107', both, body)).toMatchObject({ status: 200,
      data: { receipt_is_invoice: -1, order_db_id: 7 } });
    expect((await state(107)).rows[0]).toMatchObject({ isInvoice: -1, invoiceNumber: '', remark: body.remark });
    expect(await state(108)).toEqual(before);
    expect((await state(170)).receipts).toHaveLength(0);
  });

  it('rechecks live grants after the form is issued', async () => {
    await seed(5);
    const body = await form(105, other);
    const before = await state(105);
    await f.db.update(systemRole).set({ rules: direct }).where(eq(systemRole.id, 8101));
    expect((await call(set + '105', other, body)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(await state(105)).toEqual(before);
  });
});
