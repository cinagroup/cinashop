import { and, eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { verifyKefuLoginTarget } from "./KefuLoginTarget";
import type { Env } from "@/env";
import type { Container } from "@/lib/di";
import { storeService } from "@/models/schema";
import { clearToken, setTokenBucket } from "@/utils/cache";
import { ServiceUnavailableException, ValidateException } from "@/utils/errors";
import { createToken, md5 } from "@/utils/jwt";

export interface KefuIdentity {
  id: number;
  uid: number;
  account: string;
  avatar: string;
  nickname: string;
  phone: string;
  online: number;
}

export type KefuAuthEnv = Pick<
  Env,
  "APP_KEY" | "UPSTASH_REDIS_URL" | "UPSTASH_REDIS_TOKEN" | "PUBLIC_KEFU_ORIGIN" | "KEFU_AUTH_ALLOWED_ORIGINS" | "ALLOWED_ORIGINS"
> & { NODE_ENV?: Env["NODE_ENV"] };

function text(value: unknown, label: string, maximum: number): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new ValidateException(`请输入${label}`);
  }
  const normalized = value.trim();
  if (normalized.length > maximum) {
    throw new ValidateException(`${label}不能超过${maximum}个字符`);
  }
  return normalized;
}

export function publicKefuIdentity(
  row: typeof storeService.$inferSelect,
): KefuIdentity {
  return {
    id: row.id,
    uid: row.uid,
    account: row.account,
    avatar: row.avatar,
    nickname: row.nickname,
    phone: row.phone,
    online: row.online,
  };
}

export class KefuAuthService {
  constructor(
    private readonly container: Container,
    private readonly env: KefuAuthEnv,
  ) {}

  private async issue(kefu: typeof storeService.$inferSelect, issuedAtSeconds?: number, onIssued?: (token: string) => void, issuanceNonce?: string) {
    if (!kefu.status || !kefu.accountStatus || kefu.isDel) {
      throw new ValidateException("您已被禁止登录");
    }
    if (!Number.isSafeInteger(kefu.uid) || kefu.uid <= 0) {
      throw new ValidateException("客服账号未绑定有效用户");
    }
    const owner = await this.container.userDao.findForAuth(kefu.uid);
    if (!owner || !owner.status) {
      throw new ValidateException("客服绑定用户不存在或已禁用");
    }

    const { token, exp } = await createToken(
      kefu.id,
      "kefu",
      md5(kefu.password),
      this.env.APP_KEY,
      "cinashop",
      issuedAtSeconds,
      issuanceNonce,
    );
    onIssued?.(token);
    const stored = await setTokenBucket(
      md5(token),
      {
        uid: kefu.id,
        type: "kefu",
        token,
        exp: exp - Math.floor(Date.now() / 1000) + 60,
      },
      this.env,
    );
    if (!stored) {
      throw new ServiceUnavailableException("客服登录状态存储不可用");
    }
    return {
      token,
      exp_time: exp,
      kefuInfo: publicKefuIdentity(kefu),
    };
  }

  async login(input: Record<string, unknown>) {
    const account = text(input.account, "账号", 64);
    const password = text(input.password, "密码", 128);
    const rows = await this.container.db
      .select()
      .from(storeService)
      .where(and(eq(storeService.account, account), eq(storeService.isDel, 0)))
      .limit(1);
    const kefu = rows[0];
    if (!kefu) throw new ValidateException("账号或密码错误");
    const hash = kefu.password.replace(/^\$2[by]\$/, "$2a$");
    const valid = await bcrypt.compare(password, hash).catch(() => false);
    if (!valid) {
      throw new ValidateException("账号或密码错误");
    }
    if (Object.hasOwn(input, 'service_target')) {
      await verifyKefuLoginTarget(this.container.db, this.env, input, kefu);
    }
    return this.issue(kefu);
  }

  /** Re-read and issue for an identity already proven by scan/OAuth. */
  async loginByVerifiedIdentity(kefuId: number, uid: number, issuedAtSeconds?: number, onIssued?: (token: string) => void, issuanceNonce?: string) {
    if (!Number.isSafeInteger(kefuId) || kefuId <= 0 || !Number.isSafeInteger(uid) || uid <= 0) {
      throw new ValidateException("客服登录身份无效");
    }
    const rows = await this.container.db
      .select()
      .from(storeService)
      .where(and(
        eq(storeService.id, kefuId),
        eq(storeService.uid, uid),
        eq(storeService.isDel, 0),
      ))
      .limit(1);
    const kefu = rows[0];
    if (!kefu) throw new ValidateException("客服登录身份不存在或已失效");
    return this.issue(kefu, issuedAtSeconds, onIssued, issuanceNonce);
  }

  async logout(token: string, kefuId: number) {
    await Promise.all([
      clearToken(md5(token), this.env),
      this.container.db
        .update(storeService)
        .set({ online: 0 })
        .where(eq(storeService.id, kefuId)),
    ]);
  }
}
