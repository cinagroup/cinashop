import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemLog, user, userBill } from '@/models/schema';
import { themeDeadlines } from '@/services/content/ThemeReadService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { assertAdminAuthoritySession, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { AdminIntegralLogService, type AdminIntegralLogQuery } from './AdminIntegralLogService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';

const read = 'point_record.view', write = 'point_record_remark.manage';
const type = 'point_record_remark', page = '/marketing/user-point';
const path = (id: number) => '/adminapi/marketing/point_record/remark/' + id;
const conflict = () => new HttpApiException('积分流水或内部备注已变化，请重新读取', 409, 409);
const invalid = () => new ValidateException('积分内部备注或版本无效');
const encoder = new TextEncoder();

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(read) || !live.keys.has('integral_log.view'))))
    throw new AuthException('没有积分记录查阅权限', ApiErrorCode.ERR_AUTH);
}

function note(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || encoder.encode(value).length > 120 ||
    /[\p{Cc}\p{Cs}<>]|:\/\/|(?:token|ticket|authorization|signature)\s*[:=]/iu.test(value)) throw invalid();
  return value.trim();
}

const columns = {
  id: userBill.id, uid: userBill.uid, created: userBill.addTime, kind: userBill.type,
  link: userBill.linkId, event: userBill.eventKey, version: sql<string>`${userBill}.xmin::text`,
  hash: sql<string>`encode(sha256(convert_to(to_jsonb(${userBill})::text,'UTF8')),'hex')`,
};
async function locked(tx: DbClient, id: number) {
  const [row] = await tx.select(columns).from(userBill).where(and(eq(userBill.category, 'integral'), eq(userBill.id, id)))
    .for('update', { noWait: true });
  if (!row) throw new NotFoundException('积分流水不存在');
  return row;
}
type Bill = Awaited<ReturnType<typeof locked>>;
type Entry = typeof systemLog.$inferSelect;

async function latest(tx: DbClient, ids: number[]) {
  const logs = ids.length ? await tx.selectDistinctOn([systemLog.path]).from(systemLog)
    .where(and(eq(systemLog.type, type), inArray(systemLog.path, ids.map(path))))
    .orderBy(systemLog.path, desc(systemLog.id)) : [];
  return new Map(logs.map(log => [log.path, log]));
}

export class AdminPointRecordService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly key: string) {
    assertAdminAuthoritySession(actor);
    if (!key) throw new ServiceUnavailableException('积分备注密钥未配置');
  }

  private sign(purpose: string, ...values: unknown[]) {
    return createHmac('sha256', this.key).update(JSON.stringify([type, 1, purpose, ...values])).digest();
  }

  private revision(row: Bill, log?: Entry) {
    return Buffer.from(this.sign('revision', this.actor.id, this.actor.authVersion, this.actor.expiresAt,
      row.id, row.version, row.hash, log?.id, log?.action)).toString('hex');
  }

  // An active audit entry is both the internal note and its replay receipt.
  // Bind to the bill identity, not volatile status fields or the author's session.
  private encryptionKey(row: Bill, admin: number, time: number) {
    const key = this.sign('note', row.id, row.uid, row.created, row.kind, row.link, row.event, admin, time);
    return crypto.subtle.importKey('raw', new Uint8Array(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
  }

  private async open(row: Bill, log?: Entry) {
    if (!log) return { remark: '', command: null };
    if (log.storeId || log.merchantId || log.adminId <= 0 || log.page !== page || log.method !== 'POST' ||
      log.adminName || log.ip) throw conflict();
    try {
      const bytes = Buffer.from(log.action, 'base64url');
      if (bytes.toString('base64url') !== log.action || bytes.length < 61 || bytes.length > 180) throw conflict();
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(bytes.subarray(0, 12)) },
        await this.encryptionKey(row, log.adminId, log.addTime), new Uint8Array(bytes.subarray(12))));
      const remark = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(plain.subarray(32));
      if (note(remark) !== remark) throw conflict();
      return { remark, command: plain.slice(0, 32) };
    } catch { throw conflict(); }
  }

  list(query: AdminIntegralLogQuery, id?: number) {
    return adminReadSnapshot(this.container, async scoped => {
      const tx = scoped.db;
      await themeDeadlines(tx);
      authorize(await loadAdminAuthorityReadActor(tx, this.actor, read));
      const where = and(new AdminIntegralLogService(scoped).filterPredicate(query), id ? eq(userBill.id, id) : undefined);
      const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(userBill)
        .leftJoin(user, eq(user.uid, userBill.uid)).where(where);
      const rows = await tx.select({ ...columns, title: userBill.title, pm: userBill.pm,
        number: userBill.number, balance: userBill.balance, status: userBill.status, nickname: user.nickname })
        .from(userBill).leftJoin(user, eq(user.uid, userBill.uid)).where(where).orderBy(desc(userBill.id))
        .limit(query.limit).offset((query.page - 1) * query.limit);
      const logs = await latest(tx, rows.map(row => row.id));
      const list = await Promise.all(rows.map(async row => {
        const log = logs.get(path(row.id));
        return { id: row.id, uid: row.uid, title: row.title, nickname: row.nickname ?? '', type: row.kind, pm: row.pm,
          number: row.number, balance: row.balance, status: row.status, add_time: row.created,
          remark: (await this.open(row, log)).remark, revision: this.revision(row, log) };
      }));
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
      return { list, count, page: query.page, limit: query.limit };
    });
  }

  remark(id: number, body: Record<string, unknown>) {
    const { revision } = body, remark = note(body.remark);
    if (Object.keys(body).length !== 2 || typeof revision !== 'string' || !/^[0-9a-f]{64}$/u.test(revision)) throw invalid();
    return withAdminAuthorityWriteTx(this.container, this.actor, write, async (tx, live) => {
      authorize(live);
      const row = await locked(tx, id);
      const log = (await latest(tx, [id])).get(path(id));
      const previous = await this.open(row, log);
      const command = this.sign('command', this.actor.id, this.actor.authVersion, this.actor.expiresAt,
        id, row.version, row.hash, revision, remark);
      const replayed = !timingSafeEqual(Buffer.from(revision, 'hex'), Buffer.from(this.revision(row, log), 'hex'));
      if (replayed) {
        if (!previous.command || !timingSafeEqual(command, previous.command) || previous.remark !== remark) throw conflict();
      } else {
        // 12 IV + 32 command + <=120 UTF-8 + 16 tag fits varchar(255) as base64url.
        const addTime = Math.floor(Date.now() / 1000), adminId = this.actor.id;
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.encryptionKey(row, adminId, addTime),
          new Uint8Array(Buffer.concat([command, encoder.encode(remark)])));
        const action = Buffer.concat([iv, new Uint8Array(cipher)]).toString('base64url');
        const [saved] = await tx.insert(systemLog).values({ type, page, path: path(id), method: 'POST', action, adminId, addTime })
          .returning({ id: systemLog.id });
        await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
        const final = await locked(tx, id), audit = (await latest(tx, [id])).get(path(id));
        if (final.hash !== row.hash || final.version !== row.version || !saved || !audit || saved.id !== audit.id ||
          audit.action !== action || audit.adminId !== adminId || audit.addTime !== addTime ||
          (await this.open(final, audit)).remark !== remark) throw conflict();
      }
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, write));
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
      return { id, replayed };
    });
  }
}
