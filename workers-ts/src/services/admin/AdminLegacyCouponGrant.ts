import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeCouponIssue as issue, storeCouponUser as wallet, storeCouponIssueUser as claim, user } from '@/models/schema';
import { applyMobileUserCoupons, type MobileUserCoreExpectation } from '@/services/user/MobileUserManagementCore';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { withAdminAuthorityWriteTx, loadAdminAuthorityLiveActor,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { couponIssueRevision } from './AdminCouponIssueInput';
import { AdminCouponIssueService } from './AdminCouponIssueService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { authorizeUserGrant, beginUserGrant, type UserGrantSource } from './AdminLegacyUserGrant';
import { existingDirectoryUser } from './AdminLegacyUserReadService';
import { hasAdminPermission } from './AdminPermissionService';

const permission = 'user_coupon_grant.manage';
const invalid = () => new ValidateException('请输入明确的用户列表及赠送券发行编号');
const conflict = () => new HttpApiException('发行、库存或领取记录不一致，请重新核对', 409, 409);
const validId = (id: unknown): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0 && id <= 2147483647;
function authorize(live: AdminAuthorityLiveActor, source: UserGrantSource) {
  authorizeUserGrant(live, 'coupon.manage', source);
  if (live.level !== 0 && !hasAdminPermission(live.keys, 'coupon_record.view'))
    throw new AuthException('缺少领取记录权限', ApiErrorCode.ERR_AUTH);
}
function parse(body: Record<string, unknown>) {
  const { uid, coupon_id: issueId, request_id: requestId } = body;
  if (Object.keys(body).length !== 4 || typeof requestId !== 'string' || !validId(issueId) || !Array.isArray(uid)
    || !uid.length || uid.length > 100 || !uid.every(validId) || new Set(uid).size !== uid.length) throw invalid();
  return { uids: [...uid].sort((a, b) => a - b), issueId, requestId, revision: couponIssueRevision(body.revision) };
}

async function accounts(tx: DbClient, uids: number[], lock: boolean) {
  const select = tx.select({ uid: user.uid, version: sql<string>`xmin::text`,
    hash: sql<string>`encode(sha256(convert_to(to_jsonb(${user})::text, 'UTF8')), 'hex')`,
  }).from(user).where(and(inArray(user.uid, uids), existingDirectoryUser(), eq(user.status, 1), eq(user.adminid, 0),
    eq(user.partnerId, 0), eq(user.divisionType, 0), eq(user.divisionStatus, 0), eq(user.divisionId, 0),
    eq(user.agentId, 0), eq(user.staffId, 0))).orderBy(user.uid);
  const rows = await (lock ? select.for('update', { noWait: true }) : select);
  if (rows.length !== uids.length) throw new NotFoundException('部分平台用户不存在或不可用');
  return JSON.stringify(rows);
}

// For a single-claim issue, a wallet or a claim alone also blocks a new grant.
// Compare the two histories including orphan and duplicate recipients.
async function history(tx: DbClient, id: number, uids: number[]) {
  const [counts] = await tx.execute(sql`WITH evidence AS (
    SELECT uid, count(*) AS n, 0 AS m FROM ${wallet} WHERE issue_coupon_id=${id} GROUP BY uid
    UNION ALL SELECT uid, 0, count(*) FROM ${claim} WHERE issue_coupon_id=${id} GROUP BY uid
  ), recipients AS (SELECT uid, sum(n) AS n, sum(m) AS m FROM evidence GROUP BY uid)
  SELECT count(*)::int AS total, count(*) FILTER (WHERE uid IN ${uids})::int AS targets,
    count(*) FILTER (WHERE uid IS NULL OR uid < 1 OR n<>1 OR m<>1)::int AS damaged FROM recipients`);
  if (!counts || typeof counts.total !== 'number' || typeof counts.targets !== 'number' || counts.damaged !== 0) throw conflict();
  return { total: counts.total, targets: counts.targets };
}

async function verifyWallets(tx: DbClient, id: number, uids: number[], expected: MobileUserCoreExpectation | undefined) {
  const receipts = expected?.issueUsers, records = expected?.records;
  if (!records || !receipts || receipts.issueId !== id || receipts.before.some(count => count !== 0)
    || records.length !== uids.length || receipts.uids.join() !== uids.join()) throw conflict();
  const wallets = await tx.select().from(wallet).where(and(eq(wallet.issueCouponId, id), inArray(wallet.uid, uids)))
    .orderBy(wallet.uid).limit(uids.length + 1);
  const claims = await tx.select().from(claim).where(and(eq(claim.issueCouponId, id), inArray(claim.uid, uids)))
    .orderBy(claim.uid).limit(uids.length + 1);
  if (wallets.length !== uids.length || claims.length !== uids.length) throw conflict();
  for (const [index, row] of wallets.entries()) {
    const expected = records.find(record => record.kind === 'wallet' && record.id === row.id);
    if (!expected || row.id < 1 || row.uid !== uids[index] || row.useTime !== null
      || claims[index].uid !== row.uid || claims[index].addTime !== receipts.now) throw conflict();
    for (const [key, value] of Object.entries(expected.values)) {
      const actual = row[key as keyof typeof row];
      if (value instanceof Date ? !(actual instanceof Date) || value.getTime() !== actual.getTime() : actual !== value) throw conflict();
    }
  }
}

export async function grantCoupon(container: Container, actor: AdminAuthorityActor, appKey: string, body: Record<string, unknown>, source: UserGrantSource = 'direct') {
  const { uids, issueId, revision, requestId } = parse(body);
  return withAdminAuthorityWriteTx(container, actor, permission, async (tx, live) => {
    authorize(live, source);
    const receipt = await beginUserGrant(tx, actor.id, requestId, { operation: 'coupon_grant', issueId, revision, uids }, source);
    const output = { coupon_id: issueId, issued_count: uids.length };
    if (receipt.prior) {
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { ...output, replayed: true };
    }
    // The mobile grant core uses the same lock order: ascending users, then issue.
    const before = await accounts(tx, uids, true);
    const [row] = await tx.select().from(issue).where(eq(issue.id, issueId)).for('update', { noWait: true });
    if (!row || row.isDel || row.status !== 1 || row.receiveType !== 3) throw new NotFoundException('未找到可赠送的有效发行');
    if (![0, 1].includes(row.category) || row.appType !== 0 || row.couponType !== 0 || row.cid !== 0
      || row.receiveLimit !== 1 || row.isFullGive || row.isGiveSubscribe || row.integral || row.fullReduction !== '0.00')
      throw new ValidateException('仅支持独立发行且每人限领一次的普通通用赠送券');
    const catalog = new AdminCouponIssueService(container, appKey);
    const detail = await catalog.detailInSnapshot(tx, issueId);
    if (detail.revision !== revision || !detail.valid || detail.source_template !== null) throw conflict();
    const initial = await history(tx, issueId, uids);
    if (initial.targets || (!row.isPermanent && initial.total !== row.totalCount - row.remainCount)) throw conflict();
    let expected: MobileUserCoreExpectation | undefined;
    const result = await applyMobileUserCoupons(tx, { type: 3, uids, couponId: issueId }, receipt.audit,
      { expected: facts => { expected = facts; } });
    receipt.assertRecorded();
    await verifyWallets(tx, issueId, uids, expected);
    const after = await catalog.detailInSnapshot(tx, issueId);
    const final = await history(tx, issueId, uids);
    if (after.revision !== revision || !after.valid || after.remain_count !== row.remainCount - (row.isPermanent ? 0 : uids.length)
      || final.targets !== uids.length || final.total !== initial.total + uids.length || result.changed !== uids.length
      || (await accounts(tx, uids, false)) !== before) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, permission), source);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { ...output, replayed: false };
  });
}
