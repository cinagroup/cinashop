import type { Context, Next } from "hono";
import type { AppVariables, Env } from "@/env";
import { authMiddleware } from "@/middleware/auth";
import { InviteDashboardReadService } from "@/services/user/InviteDashboardReadService";
import { AuthException, ApiErrorCode } from "@/utils/errors";
import { jsonOk } from "@/utils/json";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Private on successful responses AND initial authentication/validation
 * failures. An ambiguous supplied credential cannot select the account. */
export async function privateInviteDashboardResponse(c: C, next: Next) {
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

/** GET /api/v2/agent/invite_dashboard — signed personal read only. */
export async function read(c: C) {
  const actor = { uid: c.get("uid") ?? 0, authVersion: c.get("socketAuthVersion") ?? "", expiresAt: c.get("socketTokenExp") ?? 0 };
  const authorize = async () => {
    await authMiddleware({ force: true, readOnly: true })(c, async () => {});
    if (c.get("uid") !== actor.uid || c.get("socketAuthVersion") !== actor.authVersion || c.get("socketTokenExp") !== actor.expiresAt) {
      throw new AuthException("登录状态已变化，请重新登录", ApiErrorCode.ERR_EXPIRED);
    }
  };
  return jsonOk(c, await new InviteDashboardReadService(c.get("container"), c.env.APP_KEY, actor, authorize)
    .read(new URL(c.req.url).searchParams));
}
