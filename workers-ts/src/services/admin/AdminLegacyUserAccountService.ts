import { and, eq } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { adminUserWriteReplay, systemLog, user, userBill, userMoney } from '@/models/schema';
import { normalizeOutRequestKey, outRequestHash } from '@/services/out/OutIdempotency';
import type { MobileUserCoreExpectation } from '@/services/user/MobileUserManagementCore';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx, loadAdminAuthorityLiveActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { applyAdminUserFinanceInTx, parseAdminUserFinanceInput, type AdminUserFinanceInput } from './AdminMobileUserService';
import { existingDirectoryUser } from './AdminLegacyUserReadService';

function target(raw: string | undefined) {
  if (!raw || !/^[1-9]\d{0,9}$/u.test(raw) || Number(raw) > 2_147_483_647)
    throw new ValidateException('用户编号无效');
  return Number(raw);
}
function adjustment(uid: number, body: Record<string, unknown>) {
  // The desktop action must never infer subtraction or the wallet from an
  // omitted field. Preserve the mobile integral aliases (0 and 2).
  if (Object.keys(body).length !== 3 || ![1, 2, '1', '2'].includes(body.status as number | string)
    || ![0, 1, 2, '0', '1', '2'].includes(body.type as number | string)
    || !['number', 'string'].includes(typeof body.number)
    || !/^\d{1,10}(?:\.\d{1,2})?$/u.test(String(body.number)))
    throw new ValidateException('调整账户、方向和数量必须明确');
  return parseAdminUserFinanceInput(uid, body);
}

function matches(row: Record<string, unknown> | undefined, expected: Record<string, unknown>) {
  if (!row || Object.entries(expected).some(([key, value]) => row[key] !== value))
    throw Error('用户账户回读不完整');
}

async function verifyFinance(tx: DbClient, actor: number, input: AdminUserFinanceInput, key: string,
  facts: MobileUserCoreExpectation | undefined, replay: boolean) {
  const hash = await outRequestHash({ operation: 'finance', input });
  const receipts = await tx.select().from(adminUserWriteReplay).where(and(
    eq(adminUserWriteReplay.adminId, actor), eq(adminUserWriteReplay.operation, 'finance'),
    eq(adminUserWriteReplay.requestKey, key))).limit(2);
  if (receipts.length !== 1) throw Error('用户账务回执缺失');
  const receipt = receipts[0];
  matches(receipt, { requestHash: hash, userId: input.uid, targetCount: 1, otherOrderId: 0, couponIssueId: 0 });
  // A subsequent adjustment may have changed the live balance. The original
  // receipt is authoritative for a retry and never causes a fresh posting.
  if (replay) return;
  if (!facts || facts.accounts.length !== 1 || facts.accounts[0].uid !== input.uid || !facts.records ||
    facts.records.length > 1) throw Error('用户账务核对数据缺失');
  const [account] = await tx.select({ nowMoney: user.nowMoney, integral: user.integral }).from(user)
    .where(and(eq(user.uid, input.uid), existingDirectoryUser()));
  matches(account, facts.accounts[0].values);
  const record = facts.records[0];
  matches(receipt, { moneyLedgerId: record?.kind === 'money' ? record.id : 0,
    integralLedgerId: record?.kind === 'integral' ? record.id : 0 });
  if (record) {
    if (!('id' in record) || record.kind !== input.kind) throw Error('用户账务类别不符');
    const [entry] = record.kind === 'money'
      ? await tx.select().from(userMoney).where(eq(userMoney.id, record.id))
      : await tx.select().from(userBill).where(eq(userBill.id, record.id));
    matches(entry, { ...record.values, type: input.status === 1 ? 'system_add' : 'system_sub' });
  }
  const logs = await tx.select({ action: systemLog.action, method: systemLog.method }).from(systemLog)
    .where(and(eq(systemLog.adminId, actor), eq(systemLog.type, 'admin_user_write'),
      eq(systemLog.path, '/api/admin/user/write/finance/' + key))).limit(2);
  if (logs.length !== 1) throw Error('用户账务审计回执缺失');
  matches(logs[0], { method: 'PUT', action: `uid=${input.uid};request_sha256=${hash}` });
}

export class AdminLegacyUserAccountService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  editOther(raw: string | undefined) {
    const uid = target(raw);
    return adminReadSnapshot(this.container, async ({ db }) => {
      await loadAdminAuthorityReadActor(db, this.actor, 'user.manage');
      // A target check, not a balance quote. The PUT locks and reads the
      // account again and owns all balance/points arithmetic and replay.
      const [account] = await db.select({ uid: user.uid }).from(user)
        .where(and(eq(user.uid, uid), existingDirectoryUser())).limit(1);
      if (!account) throw new NotFoundException('用户不存在');
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return {
        title: '调整用户账户 #' + account.uid, method: 'PUT', action: 'user/update_other/' + account.uid,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        rules: [
          { type: 'radio', field: 'type', title: '账户', value: 1,
            options: [{ label: '余额', value: 1 }, { label: '积分', value: 2 }] },
          { type: 'radio', field: 'status', title: '操作', value: 1,
            options: [{ label: '增加', value: 1 }, { label: '减少', value: 2 }] },
          { type: 'input', field: 'number', title: '金额或积分数量', value: '',
            props: { maxlength: 13, placeholder: '余额最多两位小数，积分为正整数' },
            validate: [{ required: true, message: '请输入大于零的调整数量' }] },
        ],
      };
    }).catch(adminAuthorityWriteError);
  }

  status(raw: string | undefined, rawStatus: string | undefined) {
    const uid = target(raw);
    if (rawStatus !== '0' && rawStatus !== '1') throw new ValidateException('用户状态无效');
    const status = Number(rawStatus);
    return withAdminAuthorityWriteTx(this.container, this.actor, 'user.manage', async tx => {
      const where = and(eq(user.uid, uid), existingDirectoryUser());
      const [account] = await tx.select({ status: user.status }).from(user).where(where)
        .for('update', { noWait: true });
      if (!account) throw new NotFoundException('用户不存在');
      if (account.status !== 0 && account.status !== 1) throw new ValidateException('用户当前状态异常');
      if (account.status !== status) {
        await tx.update(user).set({ status }).where(where);
        const action = JSON.stringify({ status, target: await outRequestHash({ uid }) });
        const [audit] = await tx.insert(systemLog).values({ adminId: this.actor.id, type: 'user_status',
          path: '/adminapi/user/set_status/:status/:id', page: '用户管理', method: 'PUT',
          action, addTime: Math.floor(Date.now() / 1000) }).returning({ action: systemLog.action });
        matches(audit, { action });
        const [saved] = await tx.select({ status: user.status }).from(user).where(where);
        matches(saved, { status });
      }
      await loadAdminAuthorityLiveActor(tx, this.actor, 'user.manage');
    });
  }

  updateOther(raw: string | undefined, body: Record<string, unknown>, requestKey: string | undefined,
    adminName: string, ip: string) {
    const input = adjustment(target(raw), body);
    const key = normalizeOutRequestKey(requestKey);
    return withAdminAuthorityWriteTx(this.container, this.actor, 'user.manage', async tx => {
      let facts: MobileUserCoreExpectation | undefined;
      const result = await applyAdminUserFinanceInTx(tx,
        { id: this.actor.id, name: adminName, ip, auditMethod: 'PUT' }, input, key, expected => { facts = expected; });
      await verifyFinance(tx, this.actor.id, input, key, facts, result.idempotent);
      await loadAdminAuthorityLiveActor(tx, this.actor, 'user.manage');
      return result;
    });
  }
}
