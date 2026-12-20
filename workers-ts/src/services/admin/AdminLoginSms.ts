import { createHmac, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Env } from '@/env';
import { type Container, withTx } from '@/lib/di';
import { smsRecord, systemAdmin } from '@/models/schema';
import { adminPuzzle } from '@/services/auth/LoginPuzzle';
import { secureSixDigitCode, sendAliyunTemplateSms } from '@/services/message/SmsVerificationService';
import { getRedis } from '@/utils/cache';
import { ValidateException } from '@/utils/errors';
import { auditIp, reserveAdminSms } from './AdminSmsBudget';

type Admin = typeof systemAdmin.$inferSelect;
type Phase = 'password' | 'sms';
interface Proof { expires: number; tag: string }
const denied = () => new ValidateException('登录验证错误或已过期，请重新登录');
const unavailable = () => new ValidateException('登录短信服务不可用');
const now = () => Math.floor(Date.now() / 1000);

export function adminLoginSmsRequired(env: Env & { ADMIN_LOGIN_SMS?: string }) {
  if (env.ADMIN_LOGIN_SMS === undefined || env.ADMIN_LOGIN_SMS === 'off') return false;
  if (env.ADMIN_LOGIN_SMS !== 'required') throw unavailable();
  return true;
}

export class AdminLoginSms {
  private readonly ip: string;
  private readonly agent: string;
  constructor(private readonly container: Container, private readonly env: Env, request: Request) {
    if (!adminLoginSmsRequired(env) || !env.APP_KEY?.trim() || !env.UPSTASH_REDIS_URL || !env.UPSTASH_REDIS_TOKEN)
      throw unavailable();
    this.ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    this.agent = request.headers.get('user-agent') ?? '';
  }

  private digest(...parts: unknown[]) {
    return createHmac('sha256', this.env.APP_KEY).update(JSON.stringify([
      'admin-login-sms:v1', adminPuzzle.mode(this.env), this.ip, this.agent, ...parts,
    ])).digest('hex');
  }

  private key(phase: Phase, key: string, account: string) {
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(key)) throw denied();
    return 'admin-login-' + phase + ':' + this.digest('lookup', phase, key, account);
  }

  private tag(phase: Phase, key: string, admin: Admin, expires: number, code: string) {
    if (!admin || admin.adminType !== 1 || admin.relationId !== 0 || admin.status !== 1 || admin.isDel !== 0
      || !/^1[3-9]\d{9}$/.test(admin.phone) || !admin.pwd || !admin.account) throw denied();
    return this.digest('proof', phase, key, admin.id, admin.account, admin.pwd, admin.phone, expires, code);
  }

  private async publish(phase: Phase, key: string, admin: Admin, expires: number, code = '') {
    const state = { expires, tag: this.tag(phase, key, admin, expires, code) };
    const name = this.key(phase, key, admin.account);
    const ex = expires - now();
    if (ex <= 0) throw denied();
    try {
      if (await getRedis(this.env)?.set(name, state, { nx: true, ex }) !== 'OK') throw unavailable();
    } catch { throw unavailable(); }
  }

  private async take(phase: Phase, key: string, account: string) {
    const name = this.key(phase, key, account);
    let proof: Proof | null | undefined;
    try { proof = await getRedis(this.env)?.getdel<Proof>(name); }
    catch { throw unavailable(); }
    if (!proof || !Number.isSafeInteger(proof.expires) || proof.expires <= now()
      || typeof proof.tag !== 'string' || !/^[a-f0-9]{64}$/.test(proof.tag)) throw denied();
    return proof;
  }

  private check(proof: Proof, phase: Phase, key: string, admin: Admin, code = '') {
    const expected = this.tag(phase, key, admin, proof.expires, code);
    const bytes = new TextEncoder();
    if (proof.expires <= now() || !timingSafeEqual(bytes.encode(expected), bytes.encode(proof.tag))) throw denied();
  }

  async begin(admin: Admin) {
    if (!admin.phone) throw new ValidateException('请先绑定手机号');
    const secure_key = crypto.randomUUID();
    await this.publish('password', secure_key, admin, now() + 120);
    return { phone: admin.phone.slice(0, 3) + '****' + admin.phone.slice(7), secure_key };
  }

  async send(account: string, key: string) {
    const templateCode = this.env.ALIYUN_SMS_VERIFICATION_TEMPLATE_CODE?.trim();
    if (!templateCode || templateCode.length > 50 || !this.env.ALIYUN_SMS_ACCESS_KEY_ID
      || !this.env.ALIYUN_SMS_ACCESS_KEY_SECRET || !this.env.ALIYUN_SMS_SIGN_NAME) throw unavailable();
    const proof = await this.take('password', key, account);
    const admin = await this.container.systemAdminDao.findByAccountAndType(account, 1);
    if (!admin || admin.account !== account) throw denied();
    this.check(proof, 'password', key, admin);
    const ip = await auditIp(this.ip);
    const recordId = await withTx(this.container, async tx => {
      const timestamp = await reserveAdminSms(tx, admin.phone, ip, async () => {
        const [live] = await tx.select().from(systemAdmin).where(eq(systemAdmin.id, admin.id)).limit(1).for('share');
        if (!live) throw denied();
        this.check(proof, 'password', key, live);
      });
      const [row] = await tx.insert(smsRecord).values({
        uid: 'admin:' + admin.id, phone: admin.phone, content: 'admin_login_sms (redacted)',
        addTime: timestamp, addIp: ip, template: templateCode, resultcode: 134,
      }).returning({ id: smsRecord.id });
      return row.id;
    });
    // At most one provider attempt per password challenge. No external I/O under PG locks.
    const code = secureSixDigitCode(), expires = now() + 300;
    const mark = (resultcode: number) => this.container.db.update(smsRecord).set({ resultcode }).where(eq(smsRecord.id, recordId));
    try {
      if (proof.expires <= now()) throw denied();
      await sendAliyunTemplateSms(this.env, { phone: admin.phone, templateCode,
        templateParams: { code }, outId: 'admin-login-sms-' + recordId });
    } catch {
      await mark(130);
      throw unavailable();
    }
    await mark(100);
    await this.publish('sms', key, admin, expires, code);
    return { sent: true, expires_in: expires - now() };
  }

  async consume(account: string, key: string, code: string) {
    const proof = await this.take('sms', key, account);
    if (!/^\d{6}$/.test(code)) throw denied();
    const admin = await this.container.systemAdminDao.findByAccountAndType(account, 1);
    if (!admin || admin.account !== account) throw denied();
    this.check(proof, 'sms', key, admin, code);
    return admin;
  }
}
