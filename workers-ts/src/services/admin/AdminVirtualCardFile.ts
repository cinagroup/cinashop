import { createHmac } from 'node:crypto';
import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { getRedis, getTokenBucket } from '@/utils/cache';
import { ApiErrorCode, AuthException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { parseVirtualCardSheet } from './AdminVirtualCardSheet';

const expired = () => new ValidateException('文件不存在或已过期，请重新选择文件');
const unavailable = () => new ServiceUnavailableException('卡密文件暂存不可用');
const ttl = 90;
const now = () => Math.floor(Date.now() / 1000);
export const maxSheetBytes = 2 * 1024 * 1024;

// Only the latest upload of this exact admin session is accessible. The
// opaque query value is neither a storage path nor a bearer capability.
export class AdminVirtualCardFile {
  constructor(private container: Container, private env: Env, private actor: AdminAuthorityActor, private token: string, private sessionKey: string) {}

  private authorize() {
    return adminReadSnapshot(this.container, async ({ db }) => {
      const live = await loadAdminAuthorityReadActor(db, this.actor, 'product_card_import.manage');
      if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'product.manage')))
        throw new AuthException('无权解析平台卡密文件', ApiErrorCode.ERR_AUTH);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
    });
  }

  private async recheck(until: number) {
    const current = await getTokenBucket(this.sessionKey, this.env);
    if (!current || current.type !== 'admin' || current.uid !== this.actor.id || current.token !== this.token)
      throw new AuthException('登录已失效', ApiErrorCode.ERR_LOGIN);
    await this.authorize();
    if (now() >= until) throw expired();
  }

  private digest(label: string) {
    return createHmac('sha256', this.env.APP_KEY).update(JSON.stringify(['virtual-card-file/v1', label,
      this.actor.id, this.actor.authVersion, this.actor.expiresAt, this.token])).digest();
  }

  private storage() {
    if (!this.env.UPSTASH_REDIS_URL || !this.env.UPSTASH_REDIS_TOKEN || !this.env.APP_KEY || !this.token) throw unavailable();
    const redis = getRedis(this.env);
    if (!redis) throw unavailable();
    return { redis, slot: 'admin:virtual-card:file:' + Buffer.from(this.digest('slot')).toString('hex') };
  }

  private key(file: string) {
    return crypto.subtle.importKey('raw', new Uint8Array(this.digest('seal/' + file)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  }

  async stage(read: () => Promise<string>) {
    await this.authorize();
    const { redis, slot } = this.storage();
    const text = await read();
    const count = parseVirtualCardSheet(text).length;
    const until = Math.min(now() + ttl, this.actor.expiresAt);
    const file = until + '-' + crypto.randomUUID();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.key(file), new TextEncoder().encode(text));
    const envelope = 'v1.' + Buffer.concat([iv, new Uint8Array(data)]).toString('base64url');
    try {
      if (await redis.set(slot, envelope, { ex: ttl }) !== 'OK') throw unavailable();
    } catch { throw unavailable(); }
    await this.recheck(until);
    return { file, count, expires_at: until };
  }

  async read(query: URLSearchParams) {
    const file = query.get('file');
    if (query.size !== 1 || !file || !/^[1-9]\d{9}-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(file))
      throw expired();
    const until = Number(file.slice(0, 10));
    if (until <= now() || until > now() + ttl || until > this.actor.expiresAt) throw expired();
    await this.authorize();
    const { redis, slot } = this.storage();
    let envelope: unknown;
    try { envelope = await redis.get(slot); }
    catch { throw unavailable(); }
    if (typeof envelope !== 'string' || envelope.length > 3 * 1024 * 1024 || !/^v1\.[\w-]+$/u.test(envelope)) throw expired();
    let text: string;
    try {
      const bytes = Buffer.from(envelope.slice(3), 'base64url');
      if (bytes.length <= 28 || bytes.length > maxSheetBytes + 28 || bytes.toString('base64url') !== envelope.slice(3)) throw expired();
      const decoded = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(bytes.subarray(0, 12)) },
        await this.key(file), new Uint8Array(bytes.subarray(12)));
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(decoded);
    } catch { throw expired(); }
    const rows = parseVirtualCardSheet(text);
    await this.recheck(until);
    return rows;
  }
}
