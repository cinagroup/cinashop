import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemAttachment, systemConfig, user, userBrokerage, userExtract } from '@/models/schema';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { withdrawalCents } from './UserWithdrawalService';
import { APPLICATION_CONFIG_KEYS, authorizeWithdrawalMedia, withdrawalApplicationPolicy, withdrawalMediaId } from './UserWithdrawalApplicationPolicy';
import { normalizeConfigScalar } from '@/utils/config';
import { md5 } from '@/utils/jwt';
import { HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';

export const invalidCorrection = () => new ValidateException('请核对原申请及本人确认的收款资料');
export const staleCorrection = () => new HttpApiException('更正确认失效或提现资料已变化，请重新核对', 409, 409);
export const correctionDigest = (key: string, ...parts: unknown[]) => createHmac('sha256', key)
  .update('cinashop.withdrawal.correction.v1\0').update(JSON.stringify(parts)).digest('hex');
const now = () => Math.floor(Date.now() / 1000);
const time = sql<string>`${userExtract}.xmin::text`;
type Details = { real_name: string; extract_number: string; bank_name: string; bank_address: string; qrcode_url: string };
type Snapshot = Awaited<ReturnType<typeof correctionSnapshot>>;

function validate(data: unknown, maximum: number, blank = false): string {
  if (typeof data !== 'string' || (!data && !blank) || data !== data.trim() ||
      [...data].length > maximum || /[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(data)) throw invalidCorrection();
  return data;
}

export function currentDetails(row: typeof userExtract.$inferSelect): Details {
  return { real_name: row.realName, extract_number: row.extractNumber, bank_name: row.bankName,
    bank_address: row.bankAddress, qrcode_url: row.qrcodeUrl };
}

// Follow the same lock order as apply and review. Include the immutable original
// request fingerprint, the debit and the physical row revision in every consent.
export async function correctionSnapshot(db: DbClient, key: string, id: number, lock: boolean, member?: {
  uid: number; request: string; auth: string;
}) {
  const [initial] = await db.select({ uid: userExtract.uid }).from(userExtract).where(eq(userExtract.id, id));
  if (!initial || initial.uid <= 0 || (member && member.uid !== initial.uid)) throw new NotFoundException('提现申请不存在');
  const owner = db.select().from(user).where(eq(user.uid, initial.uid)).limit(1);
  const [account] = await (lock ? owner.for('update', { noWait: true }) : owner);
  const query = db.select({ row: userExtract, version: time }).from(userExtract).where(and(
    eq(userExtract.id, id), eq(userExtract.uid, initial.uid))).limit(1);
  const [record] = await (lock ? query.for('update', { noWait: true }) : query);
  const row = record?.row;
  if (!row || !account || !account.status || account.isDel || account.deleteTime !== null ||
      account.divisionId || account.staffId || account.agentId || account.divisionType ||
      (member && (member.auth !== md5(account.pwd) || row.requestKey !== member.request)))
    throw new NotFoundException('提现申请不存在');
  if (row.status !== 0 || row.failTime || row.failMsg || row.addTime <= 0 ||
      !/^[A-Za-z0-9_-]{16,96}$/u.test(row.requestKey) || !/^[a-f0-9]{64}$/u.test(row.requestHash) ||
      !['bank', 'alipay', 'weixin'].includes(row.extractType)) throw staleCorrection();
  const debitQuery = db.select().from(userBrokerage).where(and(eq(userBrokerage.uid, row.uid),
    eq(userBrokerage.linkId, String(id)), inArray(userBrokerage.type, ['extract','extract_fail']))).limit(2);
  const debits = await (lock ? debitQuery.for('update', { noWait: true }) : debitQuery);
  const debit = debits[0], amount = withdrawalCents(row.extractPrice);
  if (!amount || debits.length !== 1 || debit.type !== 'extract' || debit.category !== 'extract' ||
      debit.pm !== 0 || debit.status !== 1 || withdrawalCents(debit.number) !== amount + withdrawalCents(row.extractFee))
    throw staleCorrection();
  const configQuery = db.select({ name: systemConfig.menuName, value: systemConfig.value }).from(systemConfig)
    .where(and(inArray(systemConfig.menuName, APPLICATION_CONFIG_KEYS), eq(systemConfig.isStore, 0)))
    .orderBy(systemConfig.id).limit(APPLICATION_CONFIG_KEYS.length + 1);
  const settings = await (lock ? configQuery.for('share', { noWait: true }) : configQuery);
  if (new Set(settings.map(r => r.name)).size !== settings.length) throw staleCorrection();
  const config = Object.fromEntries(settings.map(r => [r.name, r.value]));
  const policy = withdrawalApplicationPolicy(config);
  if (!policy.channels.some(channel => row.extractType === channel) ||
      (row.extractType === 'weixin' && normalizeConfigScalar(config.brokerage_type) !== '0')) throw staleCorrection();
  const context = correctionDigest(key, 'context', account.uid, account.pwd, debit, settings);
  return { row, context, banks: policy.banks, revision: correctionDigest(key, 'source', context, record.version, row) };
}

async function proposal(db: DbClient, source: Snapshot, input: unknown, lock: boolean) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 5) throw invalidCorrection();
  const data = input as Record<string, unknown>, { row, banks } = source;
  const bank = row.extractType === 'bank';
  const details = { real_name: validate(data.real_name, 64), extract_number: validate(data.extract_number, 64),
    bank_name: validate(data.bank_name, 64, true), bank_address: validate(data.bank_address, 256, true),
    qrcode_url: validate(data.qrcode_url, 255, true) };
  if (JSON.stringify(details) === JSON.stringify(currentDetails(row))) throw invalidCorrection();
  let media = '';
  if (bank) {
    if (!/^[1-9](?:\d{15}|\d{16}|\d{18})$/u.test(details.extract_number) || !banks.includes(details.bank_name) ||
        !details.bank_address || details.qrcode_url) throw invalidCorrection();
  } else {
    if (details.bank_name || details.bank_address) throw invalidCorrection();
    await authorizeWithdrawalMedia(db, row.uid, details.qrcode_url, lock);
    const [file] = await db.select({ version: sql<string>`${systemAttachment}.xmin::text` }).from(systemAttachment)
      .where(eq(systemAttachment.attId, withdrawalMediaId(details.qrcode_url)));
    if (!file) throw staleCorrection();
    media = file.version;
  }
  return { details, media };
}

const encoder = new TextEncoder();
async function envelopeKey(key: string, revision: string) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(key), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: encoder.encode('cinashop.withdrawal.consent.v1'),
    info: encoder.encode(revision) }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt','decrypt']);
}

// The member passes an opaque, short-lived code to the reviewer. No cleartext
// account, application request key or attachment reference leaves the form.
export function issueCorrection(container: Container, key: string, uid: number, auth: string, body: Record<string, unknown>) {
  const { id, request_id, details, confirmed } = body;
  if (Object.keys(body).length !== 4 || confirmed !== true || typeof id !== 'number' || !Number.isSafeInteger(id) ||
      id <= 0 || id > 2147483647 || typeof request_id !== 'string' || !/^[A-Za-z0-9_-]{16,96}$/u.test(request_id))
    throw invalidCorrection();
  return adminReadSnapshot(container, async ({ db }) => {
    const source = await correctionSnapshot(db, key, id, false, { uid, request: request_id, auth });
    const next = await proposal(db, source, details, false);
    const iv = crypto.getRandomValues(new Uint8Array(12)), expires = now() + 600;
    const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await envelopeKey(key, source.revision),
      encoder.encode(JSON.stringify({ ...next, expires })));
    return { id, owner_uid: uid, expires, confirmation: Buffer.concat([iv, new Uint8Array(sealed)]).toString('base64url') };
  });
}

export async function openCorrection(db: DbClient, key: string, source: Snapshot, confirmation: string, lock: boolean) {
  const bytes = Buffer.from(confirmation, 'base64url');
  if (bytes.toString('base64url') !== confirmation || bytes.length < 29) throw invalidCorrection();
  let parsed: { details: unknown; expires: number; media: string };
  try {
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(bytes.subarray(0,12)) },
      await envelopeKey(key, source.revision), new Uint8Array(bytes.subarray(12)));
    parsed = JSON.parse(new TextDecoder().decode(raw));
  } catch { throw staleCorrection(); }
  const next = await proposal(db, source, parsed.details, lock);
  if (!Number.isSafeInteger(parsed.expires) || parsed.expires <= now() || parsed.expires > now() + 600 ||
      parsed.media !== next.media) throw staleCorrection();
  return { ...next, expires: parsed.expires };
}
