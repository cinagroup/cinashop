import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, gt, gte, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemLog, userExtract as requests } from '@/models/schema';
import { themeDeadlines } from '@/services/content/ThemeReadService';
import { HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  withAdminAuthorityWriteTx, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';

const permission = 'extract.manage';
const action = 'finance/extract/remark/';
const path = (id: number) => '/adminapi/' + action + id;
const page = '/finance/extract', type = 'extract_remark';
const conflict = () => new HttpApiException('提现记录或备注版本已变化，请重新核对', 409, 409);
const invalid = () => new ValidateException('提现备注或版本无效');
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
function same(left: string, right: string) {
  const encoder = new TextEncoder(), a = encoder.encode(left), b = encoder.encode(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
const version = sql<string>`${requests}.xmin::text`;

function note(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || [...value].length > 512 ||
    /[\p{Cc}\p{Cs}<>]|:\/\/|(?:token|ticket|authorization|signature)\s*[:=]/iu.test(value)) throw invalid();
  return value.trim();
}

function target(value: string | undefined) {
  if (!value || !/^[1-9][0-9]{0,9}$/u.test(value) || Number(value) > 2147483647) throw invalid();
  return Number(value);
}

// Do not fetch old free text, payee information, financial values or request
// identifiers while deciding whether a historical row can be edited.
async function snapshot(tx: DbClient, id: number, lock: boolean) {
  const query = tx.select({
    id: requests.id, uid: requests.uid, channel: requests.extractType, created: requests.addTime, version,
    markHash: sql<string>`encode(sha256(convert_to(${requests.mark}, 'UTF8')), 'hex')`,
    otherFields: sql<string>`encode(sha256(convert_to((to_jsonb(${requests})-'mark')::text, 'UTF8')), 'hex')`,
  }).from(requests).where(and(eq(requests.id, id), gt(requests.uid, 0), inArray(requests.status, [-1, 0, 1]),
    inArray(requests.extractType, ['bank', 'weixin', 'alipay', 'balance']),
    sql`(${requests.extractType} <> 'balance' OR ${requests.status} = 1)`,
    gt(requests.extractPrice, '0'), gte(requests.extractFee, '0'),
    sql`${requests.extractPrice} <> 'NaN'::numeric AND ${requests.extractFee} <> 'NaN'::numeric`)).limit(1);
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) throw new NotFoundException('未找到可编辑的提现记录');
  return row;
}
type Row = Awaited<ReturnType<typeof snapshot>>;

export class AdminLegacyWithdrawalRemarkService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly appKey: string) {
    assertAdminAuthoritySession(actor);
    if (!appKey) throw new ServiceUnavailableException('提现备注版本签名未配置');
  }

  private sign(purpose: string, ...values: unknown[]) {
    return createHmac('sha256', this.appKey).update(JSON.stringify(['admin-withdrawal-remark-v1', purpose, ...values])).digest('hex');
  }

  private revision(row: Row) {
    return this.sign('form', this.actor.id, this.actor.authVersion, this.actor.expiresAt,
      row.id, row.version, row.markHash, row.otherFields);
  }

  private command(row: Row, revision: string) {
    return this.sign('committed', this.actor.id, this.actor.authVersion, this.actor.expiresAt,
      revision, row.id, row.version, row.markHash, row.otherFields);
  }

  // Provenance survives a later independent review. Its version/replay keys
  // do not, so even a same-value update invalidates an outstanding form.
  private receipt(row: Row, command: string, adminId: number, time: number) {
    const proof = this.sign('authored', row.id, row.uid, row.created, row.channel, row.markHash, command, adminId, time);
    return 'extract.remark;id=' + row.id + ';command=' + command + ';proof=' + proof;
  }

  private async source(tx: DbClient, row: Row) {
    if (row.markHash === digest('')) return { initial: '' };
    const label = '提现方式: ' + row.channel;
    if (row.markHash === digest(label)) return { initial: label };
    const [log] = await tx.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, path(row.id))))
      .orderBy(desc(systemLog.id)).limit(1);
    const command = log && /;command=([0-9a-f]{64});proof=[0-9a-f]{64}$/u.exec(log.action)?.[1];
    if (!log || !command || log.adminId <= 0 || log.method !== 'PUT' || log.page !== page || log.storeId !== 0 || log.merchantId !== 0 ||
      !same(log.action, this.receipt(row, command, log.adminId, log.addTime))) throw conflict();
    return { log, command };
  }

  form(rawId: string | undefined) {
    const id = target(rawId);
    return adminReadSnapshot(this.container, async scoped => {
      const tx = scoped.db;
      await themeDeadlines(tx);
      await loadAdminAuthorityReadActor(tx, this.actor, permission);
      const row = await snapshot(tx, id, false);
      const source = await this.source(tx, row);
      let value = source.initial;
      if (value === undefined) {
        const [verified] = await tx.select({ mark: requests.mark }).from(requests).where(eq(requests.id, id));
        if (!verified || digest(verified.mark) !== row.markHash || note(verified.mark) !== verified.mark) throw conflict();
        value = verified.mark;
      }
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
      return { title: '提现内部备注', action: action + id, method: 'PUT', rules: [
        { type: 'input', field: 'mark', title: '备注', value, props: { maxlength: 512 },
          info: '仅供后台查阅，请勿填写收款资料或账户信息', validate: [{ required: true, message: '请输入备注' }] },
        { type: 'hidden', field: 'revision', value: this.revision(row) },
      ] };
    }).catch(adminAuthorityWriteError);
  }

  save(rawId: string | undefined, body: Record<string, unknown>) {
    const id = target(rawId), mark = note(body.mark), revision = body.revision;
    if (Object.keys(body).some(key => !['mark', 'revision'].includes(key)) ||
      typeof revision !== 'string' || !/^[0-9a-f]{64}$/u.test(revision)) throw invalid();
    return withAdminAuthorityWriteTx(this.container, this.actor, permission, async tx => {
      const row = await snapshot(tx, id, true);
      const source = await this.source(tx, row);
      if (!same(revision, this.revision(row))) {
        if (row.markHash !== digest(mark) || !source.command || !same(source.command, this.command(row, revision))) throw conflict();
      } else if (row.markHash !== digest(mark)) {
        if (mark.startsWith('提现方式:')) throw invalid();
        const [changed] = await tx.update(requests).set({ mark })
          .where(and(eq(requests.id, id), sql`${version} = ${row.version}`)).returning({ id: requests.id });
        if (changed?.id !== id) throw conflict();
        const updated = await snapshot(tx, id, true);
        if (updated.markHash !== digest(mark) || updated.otherFields !== row.otherFields) throw conflict();
        const addTime = Math.floor(Date.now() / 1000);
        const summary = this.receipt(updated, this.command(updated, revision), this.actor.id, addTime);
        const [log] = await tx.insert(systemLog).values({
          type, path: path(id), page, adminId: this.actor.id, method: 'PUT', action: summary, addTime,
        }).returning({ id: systemLog.id });
        await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
        const final = await snapshot(tx, id, true);
        const audit = (await this.source(tx, final)).log;
        if (final.otherFields !== row.otherFields || final.markHash !== updated.markHash || final.version !== updated.version ||
          !log || !audit || log.id !== audit.id || audit.adminId !== this.actor.id || audit.action !== summary || audit.addTime !== addTime ||
          audit.adminName || audit.ip) throw conflict();
      }
      await loadAdminAuthorityLiveActor(tx, this.actor, permission);
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
    });
  }
}
