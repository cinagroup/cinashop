import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { COUPON_PRODUCT_SCOPE_FENCE_SQL } from '@/migrations/couponProductScopeFence';
import { storeBrand, storeCouponIssue, storeOrderPromotions, storeProductAttrValue, storeProductRelation,
  storePromotions, storePromotionsAuxiliary, systemLog, systemMenus, systemRole } from '@/models/schema';
import { promotionStatusAdmission } from '@/services/admin/AdminLegacyPromotionPermission';
import { AdminPermissionService, hasAdminPermission, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { couponIssueBody } from './helpers/couponIssueFixture';
import { couponTemplateSnapshot, couponTemplateTables, seedCouponTemplates } from './helpers/couponTemplateFixture';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const base = '/adminapi/marketing/', issue = 'coupon', promo = 'promotions', issuer = 'coupon.manage';
const domains = ['time_discount', 'nth_discount', 'full_discount', 'full_gift'];
const managers = domains.map(key => key + '.manage'), allViews = domains.map(key => key + '.view').join(',') + ',coupon.view';
const other = 'coupon_template.manage,coupon_template_issue.manage,activity.manage,activity_frame.manage';
const numeric = '9421,9422';
const paths = { coupon: base + 'coupon/status/', promotions: base + 'promotions/set_status/' };
type Kind = keyof typeof paths;
type Body = { status: number; msg: string; data: { id: number; revision: string; list: { id: number; revision: string }[] } };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => ({ ...await couponTemplateSnapshot(f.db),
  roots: await f.db.select().from(storePromotions).orderBy(storePromotions.id),
  links: await f.db.select().from(storePromotionsAuxiliary).orderBy(storePromotionsAuxiliary.id) });
const rows = async () => f.db.select().from(storePromotions).orderBy(storePromotions.id);

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([...couponTemplateTables, storePromotions, storePromotionsAuxiliary, storeBrand,
    storeProductAttrValue, storeProductRelation, storeOrderPromotions],
    [issuer, ...managers, allViews, other, numeric, promotionStatusAdmission]);
  session.mockReturnValue(f.session);
  await f.exec(COUPON_PRODUCT_SCOPE_FENCE_SQL);
  await seedCouponTemplates(f.db);
  await f.db.insert(systemMenus).values([
    { id: 9421, authType: 2, apiUrl: paths[issue] + '<id>/<status>', methods: 'GET' },
    { id: 9422, authType: 2, apiUrl: paths[promo] + '<id>/<status>', methods: 'GET' },
  ]);
  for (const [index, name] of domains.entries()) {
    const id = index + 1, root = { promotionsType: id, name, status: 1, productPartakeType: 1,
      thresholdType: id === 2 ? 2 : 1, threshold: '2.00', discount: '50.00', discountType: 2, giveIntegral: id === 4 ? 5 : 0,
      startTime: 1, stopTime: Math.floor(Date.now() / 1000) + 86400 };
    await f.db.insert(storePromotions).values([
      { ...root, id }, { ...root, id: id + 10, pid: id, threshold: '4.00' },
      { ...root, id: id + 20, type: 2 }, { ...root, id: id + 30, storeId: 1 },
      { ...root, id: id + 40, isDel: 1 }, { ...root, id: id + 50, status: 0, stopTime: 2 },
    ]);
  }
  await f.db.insert(storePromotions).values([
    { id: 94, pid: 4, promotionsType: 4, type: 2, storeId: 1, status: 1 },
    { id: 95, pid: 4, promotionsType: 4, storeId: 2, status: 1 },
    { id: 96, pid: 4, promotionsType: 4, isDel: 1, status: 1 },
    { id: 97, pid: 4, promotionsType: 1, status: 1 }, { id: 99, promotionsType: 5, name: '装饰活动' },
  ]);
}, 30000);
beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

function headers(kind: Kind, id: number, status: number, revision = '0'.repeat(64), request = crypto.randomUUID()): Record<string, string> {
  return { 'X-Confirm-Marketing-Status': kind + ':' + id + ':' + status, 'X-Admin-Operation-Id': request, 'X-Admin-Revision': revision };
}
async function legacy(kind: Kind, suffix: string, role: string | null, extra: Record<string, string>) {
  const response = await f.request(paths[kind] + suffix, role, 'GET', undefined, extra);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  const result = await response.json() as Body;
  expect(response.status).toBe(result.status === 409 ? 409 : 200);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}
async function ok(path: string, role: string, method = 'GET', body?: unknown) {
  const response = await f.request(base + path, role, method, JSON.stringify(body));
  const result = await response.json() as Body;
  expect(result.status, result.msg).toBe(200);
  return result.data;
}
const couponRevision = async (id: number) => (await ok('coupon/copy/' + id, issuer)).revision;
const revision = async (id: number) => {
  const type = id % 10;
  const page = await ok('promotions/list/' + type, allViews);
  return page.list.find(row => row.id === id)!.revision;
};

it.each([issue, promo] as const)('isolates %s from viewers, raw numeric menus, adjacent domains, HEAD and unconfirmed GETs', async kind => {
  const id = kind === issue ? 46001 : 1, path = paths[kind], suffix = id + '/0', confirmation = headers(kind, id, 0);
  const manager = kind === issue ? issuer : managers[0], access = kind === issue ? issuer : promotionStatusAdmission;
  const before = await snapshot();
  const service = new AdminPermissionService(f.session.container);
  expect(await service.resolveRulePermissionKeys(numeric)).toEqual([]);
  expect(await service.resolveRulePermissionKeys(promotionStatusAdmission)).toEqual([]);
  expect(hasAdminPermission(new Set([promotionStatusAdmission]), promotionStatusAdmission)).toBe(false);
  for (const target of [path + ':id/:status', path + suffix]) {
    expect(requiredAdminPermission('GET', target)).toBe(access);
    for (const verb of ['HEAD', 'POST', 'PUT', 'DELETE', 'PATCH']) expect(requiredAdminPermission(verb, target)).toBeNull();
  }
  expect(requiredAdminPermission('PUT', paths.coupon + id)).toBe('coupon_template.manage');
  for (const denied of [null, 'customer', numeric, other, allViews, promotionStatusAdmission, kind === issue ? managers[0] : issuer])
    expect((await legacy(kind, suffix, denied, confirmation)).status).toBe(denied === null ? ApiErrorCode.ERR_LOGIN
      : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
  expect((await f.request(path.replace('/adminapi/', '/api/admin/') + suffix, manager)).status).toBe(404);
  for (const bad of ['0/0', '01/0', '%31/0', '2147483648/0', '99999999999/0', '1/2', '1/01', '1/%30', suffix + '?id=1']) {
    expect(requiredAdminPermission('GET', path + bad)).toBeNull();
    expect((await legacy(kind, bad, manager, confirmation)).status).toBe(400);
  }
  const invalid: Record<string, string>[] = [
    headers(kind, id, 1), headers(kind, id + 1, 0), headers(kind === issue ? promo : issue, id, 0),
    { 'X-Confirm-Marketing-Status': '' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Mode': 'navigate' },
    { 'Origin': 'https://external.invalid' }, { 'Referer': 'https://external.invalid/item' }, { 'Sec-Purpose': 'prefetch' },
    { 'Content-Length': '1' }, { 'Transfer-Encoding': 'chunked' },
  ];
  for (const extra of invalid) expect((await legacy(kind, suffix, manager, { ...confirmation, ...extra })).status).toBe(400);
  expect((await legacy(kind, suffix, manager, {})).status).toBe(400);
  const head = await f.request(path + suffix, manager, 'HEAD', undefined, confirmation);
  expect(head.headers.get('cache-control')).toBe('private, no-store');
  expect(await head.text()).toBe('');
  expect(session).not.toHaveBeenCalled();
  const invalidCommand: Record<string, string>[] = [{ 'X-Admin-Operation-Id': 'bad' }, { 'X-Admin-Revision': '0'.repeat(63) }];
  for (const extra of invalidCommand)
    expect((await legacy(kind, suffix, manager, { ...confirmation, ...extra })).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('enables an undeleted historical -1 issue, preserves scope and replays across PUT and GET without resetting later status', async () => {
  const { id } = await ok('coupon/save_coupon', issuer, 'POST', couponIssueBody());
  await f.db.update(storeCouponIssue).set({ status: -1 }).where(eq(storeCouponIssue.id, id));
  const original = await snapshot(), first = await couponRevision(id);
  const issueRow = async () => (await f.db.select().from(storeCouponIssue).where(eq(storeCouponIssue.id, id)))[0];
  const initial = await issueRow(), request_id = crypto.randomUUID(), on = headers(issue, id, 1, first, request_id);
  const saved = await legacy(issue, id + '/1', issuer, on);
  expect(saved, saved.msg).toMatchObject({ status: 200, data: { id } });
  expect(await issueRow()).toEqual({ ...initial, status: 1 });
  const current = await snapshot();
  expect(await ok('coupon/released/status/' + id, issuer, 'PUT', { request_id, revision: first, status: 1 })).toEqual({ id });
  expect((await legacy(issue, id + '/0', issuer, headers(issue, id, 0, first, request_id))).status).toBe(400);
  expect((await legacy(issue, id + '/0', issuer, headers(issue, id, 0, first))).status).toBe(400);
  expect(await snapshot()).toEqual(current);
  const stop = { request_id: crypto.randomUUID(), revision: await couponRevision(id), status: 0 };
  await ok('coupon/released/status/' + id, issuer, 'PUT', stop);
  const after = await snapshot();
  expect((await legacy(issue, id + '/0', issuer, headers(issue, id, 0, stop.revision, stop.request_id))).status).toBe(200);
  expect((await legacy(issue, id + '/1', issuer, on)).status).toBe(200);
  expect(await issueRow()).toEqual({ ...initial, status: 0 });
  expect(await snapshot()).toEqual(after);
  expect({ ...after, store_coupon_issue: null, system_log: null }).toEqual({ ...original, store_coupon_issue: null, system_log: null });
});

it.each(domains)('dispatches %s status to the authorized root and its eligible tiers, retaining modern receipts', async key => {
  const id = domains.indexOf(key) + 1, manager = key + '.manage', request_id = crypto.randomUUID();
  const first = await revision(id), stop = headers(promo, id, 0, first, request_id);
  const before = await snapshot(), missing = await legacy(promo, '999/0', manager, headers(promo, 999, 0, first));
  expect(missing.status).toBe(404);
  for (const denied of managers.filter(value => value !== manager))
    expect(await legacy(promo, id + '/0', denied, stop)).toEqual(missing);
  for (const target of [id + 10, id + 20, id + 30, id + 40, 99])
    expect(await legacy(promo, target + '/0', manager, headers(promo, target, 0, first))).toEqual(missing);
  const expired = id + 50;
  expect((await legacy(promo, expired + '/1', manager, headers(promo, expired, 1, await revision(expired)))).status).toBe(400);
  expect(await snapshot()).toEqual(before);
  const saved = await legacy(promo, id + '/0', manager, stop);
  expect(saved, saved.msg).toMatchObject({ status: 200, data: { id } });
  const stopped = await snapshot();
  // Only full-gift propagates status to platform, active, same-type tiers.
  const expected = (status: 0 | 1) => before.roots.map(row => row.id === id || (id === 4 && row.id === 14)
    ? { ...row, status, updateTime: expect.any(Number) } : row);
  expect(stopped.roots).toEqual(expected(0));
  expect(stopped.links).toEqual(before.links);
  const modern = ['time-discounts', 'nth-discounts', 'full-discounts', 'full-gifts'][id - 1] + '/' + id + '/status';
  expect(await ok(modern, manager, 'PATCH', { status: 0, revision: first, request_id })).toEqual({ id });
  for (const nonce of [request_id, crypto.randomUUID()])
    expect((await legacy(promo, id + '/1', manager, headers(promo, id, 1, first, nonce))).status).toBe(409);
  expect(await snapshot()).toEqual(stopped);
  const on = { status: 1, revision: await revision(id), request_id: crypto.randomUUID() };
  const enabled = await legacy(promo, id + '/1', manager, headers(promo, id, 1, on.revision, on.request_id));
  expect(enabled, enabled.msg).toMatchObject({ status: 200, data: { id } });
  const after = await snapshot();
  expect((await legacy(promo, id + '/0', manager, stop)).status).toBe(200);
  expect(await rows()).toEqual(expected(1));
  expect(await snapshot()).toEqual(after);
});

it('rolls back both domains if logging fails or the specific grant is lost before commit', async () => {
  const first = await couponRevision(46001), second = await revision(1);
  const before = await snapshot(), logs = await f.db.select().from(systemLog);
  for (const failure of ['reject', 'revoke']) {
    const action = failure === 'reject' ? "RAISE EXCEPTION 'private-fixture';" :
      "UPDATE system_role SET rules='full_gift.manage' WHERE id=NEW.admin_id;";
    await f.exec("CREATE FUNCTION reject_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN " + action + " RETURN NEW; END; $$");
    await f.exec('CREATE TRIGGER block_change AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION reject_change()');
    try {
      for (const [kind, id, role, rev] of [[issue, 46001, issuer, first], [promo, 1, managers[0], second]] as const) {
        const result = await legacy(kind, id + '/0', role, headers(kind, id, 0, rev));
        expect(result, result.msg).toMatchObject({ status: failure === 'reject' ? 500 : 400011, data: null });
        expect(result.msg).not.toContain('private-fixture');
      }
    } finally { await f.exec('DROP TRIGGER block_change ON system_log'); await f.exec('DROP FUNCTION reject_change()'); }
    expect(await snapshot()).toEqual(before);
    expect(await f.db.select().from(systemLog)).toEqual(logs);
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8100)))[0].rules).toBe(issuer);
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8101)))[0].rules).toBe(managers[0]);
  }
});
