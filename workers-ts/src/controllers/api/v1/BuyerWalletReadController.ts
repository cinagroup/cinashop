import type { Context, Next } from "hono";
import type { AppVariables, Env } from "@/env";
import { authMiddleware } from "@/middleware/auth";
import { BuyerWalletReadService } from "@/services/user/BuyerWalletReadService";
import { AuthException, ApiErrorCode } from "@/utils/errors";
import { jsonOk } from "@/utils/json";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Private even on initial auth/query failure. Conflicting supplied
 * credential headers never select another owner's wallet. */
export async function privateBuyerWalletResponse(c: C, next: Next) {
  c.header("Cache-Control", "private, no-store");
  c.header("Pragma", "no-cache");
  c.header("Referrer-Policy", "no-referrer");
  const supplied = [c.req.header("Authori-zation"), c.req.header("Authorization")]
    .filter((value): value is string => value !== undefined);
  const tokens = supplied.map(value => value.replace(/^Bearer\s+/, "").trim());
  if (tokens.some(value => !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value))
    || new Set(tokens).size > 1) throw new AuthException("登录凭证无效");
  await next();
}

function wallet(c: C) {
  const actor = { uid: c.get("uid") ?? 0, authVersion: c.get("socketAuthVersion") ?? "", expiresAt: c.get("socketTokenExp") ?? 0 };
  const authorize = async () => {
    await authMiddleware({ force: true, readOnly: true })(c, async () => {});
    if (c.get("uid") !== actor.uid || c.get("socketAuthVersion") !== actor.authVersion || c.get("socketTokenExp") !== actor.expiresAt) {
      throw new AuthException("登录状态已变化，请重新登录", ApiErrorCode.ERR_EXPIRED);
    }
  };
  return new BuyerWalletReadService(c.get("container"), actor, authorize);
}

export async function overview(c: C) {
  return jsonOk(c, await wallet(c).overview(new URL(c.req.url).searchParams));
}

export async function history(c: C) {
  return jsonOk(c, await wallet(c).history(new URL(c.req.url).searchParams));
}
