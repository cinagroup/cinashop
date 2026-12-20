import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, gt, or, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeService as staff, storeServiceLog as message, storeServiceRecord as record, user } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { activeDirectoryStaff, ordinaryDirectoryUser } from './AdminLegacyServiceDirectory';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const directory = 'service_record.view', transcript = 'service_dialogue.view';
const invalid = () => new ValidateException('请核对客服编号、接待记录和分页参数');
const missing = () => new NotFoundException('没有可审阅的客服接待记录');
function positive(raw: string | null | undefined, max = 2147483647) {
  if (!raw || !/^[1-9]\d{0,9}$/u.test(raw) || Number(raw) > max) throw invalid();
  return Number(raw);
}
function pagination(params: URLSearchParams, allowed: string[]) {
  for (const name of params.keys())
    if (!['page', 'limit', ...allowed].includes(name) || params.getAll(name).length !== 1) throw invalid();
  const page = positive(params.get('page') ?? '1', 5001), limit = positive(params.get('limit') ?? '20', 50);
  const offset = (page - 1) * limit;
  if (offset > 5000) throw invalid();
  return { page, limit, offset };
}

async function subject(db: DbClient, actor: AdminAuthorityActor, id: number, detail: boolean) {
  const admin = await loadAdminAuthorityReadActor(db, actor, detail ? transcript : directory);
  if (admin.divisionId || (admin.level !== 0 && (!admin.keys.has(directory) || (detail && !admin.keys.has(transcript))
    || !['service_directory.view', 'service.view', 'user.view'].every(k => hasAdminPermission(admin.keys, k)))))
    throw new AuthException('无权审阅平台客服接待记录', ApiErrorCode.ERR_AUTH);
  const [agent] = await db.select({ id: staff.id, uid: staff.uid, version: sql<string>`${staff}.xmin::text` })
    .from(staff).innerJoin(user, eq(user.uid, staff.uid)).where(and(activeDirectoryStaff, eq(staff.id, id),
      sql`NOT EXISTS (SELECT 1 FROM store_service previous WHERE previous.uid=${staff.uid} AND previous.id<>${staff.id})`));
  if (!agent) throw missing();
  return agent;
}

type Agent = Awaited<ReturnType<typeof subject>>;
const selection = { id: record.id, peer: record.toUid, online: record.online, unread: record.messageNum,
  add_time: record.addTime, update_time: record.updateTime, message_type: record.messageType,
  version: sql<string>`${record}.xmin::text`, person: sql<string>`${user}.xmin::text` };
function visible(agent: Agent) {
  // user_id is the owning agent UID. Never resolve it from the admin ID, the
  // caller's target UID or a guest's numeric visitor ID.
  return and(eq(record.userId, agent.uid), eq(record.isTourist, 0), gt(record.id, 0), gt(record.toUid, 0),
    ordinaryDirectoryUser, sql`${record.toUid} <> ${agent.uid}
      AND NOT EXISTS (SELECT 1 FROM store_service other WHERE other.uid=${record.toUid})
      AND NOT EXISTS (SELECT 1 FROM store_service_record sibling WHERE sibling.to_uid=${record.toUid}
        AND sibling.is_tourist=0 AND sibling.id<>${record.id})
      AND NOT EXISTS (SELECT 1 FROM store_service_log foreign_log WHERE foreign_log.mer_id<>0
        AND foreign_log.is_tourist=0 AND ((foreign_log.uid=${agent.uid} AND foreign_log.to_uid=${record.toUid})
          OR (foreign_log.to_uid=${agent.uid} AND foreign_log.uid=${record.toUid})))`);
}

// Review ordinary conversation text only. No attachment URLs, embedded order
// references, contact cards, markup or authentication material in this DTO.
function reviewText(value: string | null): string | null {
  if (!value) return null;
  const text = value.normalize('NFKC').trim();
  if (!text || !/^[\p{Script=Han}A-Za-z0-9 ，。！？、…,.!?()“”‘’~-]{1,500}$/u.test(text)
    || /[a-z]\.[a-z]|https?|www|secret|token|password|bearer|wechat|密码|验证码|口令|账号|地址|收件|电话|手机|微信|身份证|银行卡|邮箱|姓名/iu.test(text)
    || (text.match(/[0-9零一二三四五六七八九〇幺]/gu)?.length ?? 0) >= 4 || /[a-z0-9]{16}/iu.test(text)) return null;
  return text;
}

export class AdminServiceConversation {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly key: string) {}

  private version(agent: Agent, row: { id: number; peer: number; version: string; person: string }) {
    if (!this.key) throw new ServiceUnavailableException('接待记录校验不可用');
    return createHmac('sha256', this.key).update(JSON.stringify(['service-review-v1', this.actor.id,
      this.actor.authVersion, this.actor.expiresAt, agent.id, agent.uid, agent.version,
      row.id, row.peer, row.version, row.person])).digest('hex');
  }

  records(raw: string | undefined, params: URLSearchParams) {
    const id = positive(raw), { page, limit, offset } = pagination(params, ['online', 'unread']);
    const flag = (key: string) => {
      const raw = params.get(key);
      if (raw === null) return undefined;
      if (raw !== '0' && raw !== '1') throw invalid();
      return Number(raw);
    };
    const online = flag('online'), unread = flag('unread');
    return adminReadSnapshot(this.container, async ({ db }) => {
      const agent = await subject(db, this.actor, id, false);
      const where = and(visible(agent), online === undefined ? undefined : eq(record.online, online),
        unread === undefined ? undefined : unread ? gt(record.messageNum, 0) : eq(record.messageNum, 0));
      const join = eq(user.uid, record.toUid);
      const [total] = await db.select({ count: sql<number>`count(*)::int` }).from(record).innerJoin(user, join).where(where);
      const rows = await db.select(selection).from(record).innerJoin(user, join).where(where)
        .orderBy(desc(record.updateTime), desc(record.id)).limit(limit).offset(offset);
      const list = rows.map(row => ({ id: row.id, service_id: id, online: row.online, mssage_num: row.unread,
        add_time: row.add_time, update_time: row.update_time, message_type: row.message_type, version: this.version(agent, row) }));
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { list, count: total.count, page, limit };
    }).catch(adminAuthorityWriteError);
  }

  dialogue(params: URLSearchParams, ifMatch?: string) {
    const { page, limit, offset } = pagination(params, ['service_id', 'record_id', 'msn_type']);
    const id = positive(params.get('service_id')), recordId = positive(params.get('record_id'));
    const type = params.has('msn_type') ? positive(params.get('msn_type'), 7) : undefined;
    const version = /^"([a-f0-9]{64})"$/u.exec(ifMatch ?? '')?.[1];
    if (!version) throw invalid();
    return adminReadSnapshot(this.container, async ({ db }) => {
      const agent = await subject(db, this.actor, id, true);
      const [row] = await db.select(selection).from(record).innerJoin(user, eq(user.uid, record.toUid))
        .where(and(visible(agent), eq(record.id, recordId)));
      if (!row) throw missing();
      if (!timingSafeEqual(Buffer.from(version), Buffer.from(this.version(agent, row))))
        throw new HttpApiException('接待记录已变化，请重新选择', 409, 409);
      const where = and(eq(message.merId, 0), eq(message.isTourist, 0),
        type === undefined ? undefined : eq(message.msnType, type),
        or(and(eq(message.uid, agent.uid), eq(message.toUid, row.peer)),
          and(eq(message.uid, row.peer), eq(message.toUid, agent.uid))));
      const [total] = await db.select({ count: sql<number>`count(*)::int` }).from(message).where(where);
      const rows = await db.select({ id: message.id, sender: message.uid, msn_type: message.msnType,
        add_time: message.addTime, type: message.type,
        text: sql<string | null>`case when ${message.msnType}=1 and octet_length(${message.msn})<=2000 then ${message.msn} end`,
      }).from(message).where(where).orderBy(desc(message.id)).limit(limit).offset(offset);
      const list = rows.map(({ sender, text, ...entry }) => {
        const msn = reviewText(text);
        return { ...entry, direction: sender === agent.uid ? 'service' : 'customer', msn, redacted: msn === null };
      });
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { service_id: id, record_id: recordId, list, count: total.count, page, limit };
    }).catch(adminAuthorityWriteError);
  }
}
