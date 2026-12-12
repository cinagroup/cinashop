import { and, count, eq, ne } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, type DbClient } from '@/lib/di';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
import { memberCard, memberCardBatch, memberShip, systemLog } from '@/models/schema';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx } from '@/services/admin/AdminAuthorityWriteService';
import { AdminPaidMembershipService } from '@/services/user/AdminPaidMembershipService';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
type Target = { id: number; status: 0 | 1 } & ({ kind: 'card'; batch: number } | { kind: 'batch' } | { kind: 'plan' });
type Kind = Target['kind'];
const permission = 'paid_membership.manage';

function invalid(): never { throw new ValidateException('会员状态目标或参数无效'); }
function id(raw: string | null | undefined) {
  if (!raw || !/^[1-9][0-9]{0,9}$/u.test(raw) || Number(raw) > 2147483647) invalid();
  return Number(raw);
}
function flag(raw: string | null): 0 | 1 {
  if (raw !== '0' && raw !== '1') invalid();
  return raw === '1' ? 1 : 0;
}

function parse(kind: Kind, c: C, url: URL): Target {
  const query = url.searchParams;
  // All values in this contract are ASCII decimal integers or the literal
  // field=status. Reject alternate encodings, aliases, empty and repeated keys.
  if (url.search.length > 256 || url.search !== '?' + query.toString() || c.req.url.includes('#')
    || c.req.header('X-Admin-Revision') !== undefined || c.req.header('X-Admin-Operation-Id') !== undefined) invalid();
  if (kind === 'card') {
    if (url.pathname !== '/adminapi/user/member_card/set_status' || query.size !== 3) invalid();
    return { kind, id: id(query.get('card_id')), batch: id(query.get('card_batch_id')), status: flag(query.get('status')) };
  }
  if (query.size !== 2) invalid();
  if (kind === 'batch') {
    const batch = id(c.req.param('id'));
    if (url.pathname !== '/adminapi/user/member_batch/set_value/' + batch || query.get('field') !== 'status') invalid();
    return { kind, id: batch, status: flag(query.get('value')) };
  }
  if (url.pathname !== '/adminapi/user/member_ship/set_ship_status') invalid();
  return { kind, id: id(query.get('id')), status: flag(query.get('is_del')) };
}
function confirmation(target: Target) {
  if (target.kind === 'card') return 'card:' + target.batch + ':' + target.id + ':' + target.status;
  if (target.kind === 'batch') return 'batch:' + target.id + ':all:' + target.status;
  return 'plan:' + target.id + ':is_del:' + target.status;
}
function gate(kind: Kind) {
  return privateConfirmedAdminGet('X-Confirm-Membership-Status', (c, url) => confirmation(parse(kind, c, url)));
}

function changing(current: number | undefined, target: number) {
  if (current === undefined) throw new NotFoundException('会员状态目标不存在');
  if (current !== 0 && current !== 1) throw new ValidateException('历史状态异常，请先核对');
  if (current === target) throw new ValidateException('目标状态未变化');
}
function verified(ok: boolean) {
  if (!ok) throw new Error('会员状态回读不一致');
}

async function change(tx: DbClient, target: Target) {
  const service = new AdminPaidMembershipService(createContainerFromDb(tx));
  const { id, status } = target;
  if (target.kind === 'plan') {
    const where = eq(memberShip.id, id);
    const [old] = await tx.select({ state: memberShip.isDel }).from(memberShip).where(where).for('update');
    changing(old?.state, status);
    const saved = await service.setPlanStatus(id, status);
    const [row] = await tx.select({ state: memberShip.isDel }).from(memberShip).where(where);
    verified(saved.id === id && row?.state === status);
    return saved;
  }
  if (target.kind === 'card') {
    // The key is composite. Equal card IDs in other batches are unrelated.
    const where = and(eq(memberCard.id, id), eq(memberCard.cardBatchId, target.batch));
    const [old] = await tx.select({ state: memberCard.status }).from(memberCard).where(where).for('update');
    changing(old?.state, status);
    const saved = await service.setCardStatus({ card_id: id, card_batch_id: target.batch, status });
    const [row] = await tx.select({ state: memberCard.status }).from(memberCard).where(where);
    verified(saved.id === id && saved.card_batch_id === target.batch && row?.state === status);
    return saved;
  }
  const where = eq(memberCardBatch.id, id);
  const [old] = await tx.select({ state: memberCardBatch.status }).from(memberCardBatch).where(where).for('update');
  // Prevent a retry from resetting a single card changed after this batch switched.
  changing(old?.state, status);
  const saved = await service.setBatchValue(id, { field: 'status', value: status });
  const [row] = await tx.select({ state: memberCardBatch.status }).from(memberCardBatch).where(where);
  const [different] = await tx.select({ n: count() }).from(memberCard)
    .where(and(eq(memberCard.cardBatchId, id), ne(memberCard.status, status)));
  verified(saved.id === id && row?.state === status && different.n === 0);
  return saved;
}

function command(kind: Kind) {
  return async (c: C) => {
    const target = parse(kind, c, new URL(c.req.url));
    const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
    const result = await withAdminAuthorityWriteTx(c.get('container'), actor, permission, async tx => {
      const saved = await change(tx, target);
      const admin = c.get('adminInfo');
      await tx.insert(systemLog).values({
        adminId: actor.id, adminName: (admin?.realName || admin?.account || '').slice(0, 64),
        path: c.req.path, page: '/member', method: 'GET', type: 'paid_membership',
        action: 'status;' + confirmation(target), addTime: Math.floor(Date.now() / 1000),
      });
      await loadAdminAuthorityLiveActor(tx, actor, permission);
      return saved;
    });
    return jsonOk(c, result, '修改成功');
  };
}
export const privateCard = gate('card'), privateBatch = gate('batch'), privatePlan = gate('plan');
export const card = command('card'), batch = command('batch'), plan = command('plan');
