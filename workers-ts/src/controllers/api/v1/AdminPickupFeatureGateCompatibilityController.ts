import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { AdminLegacyPickupFeatureGateService, assertLegacyPickupFeatureGateRequest } from "@/services/admin/AdminLegacyPickupFeatureGateService";
import { jsonOk } from "@/utils/json";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
};
export async function status(c: C) {
  assertLegacyPickupFeatureGateRequest(new URL(c.req.url));
  return jsonOk(c, await new AdminLegacyPickupFeatureGateService(c.get("container")).status());
}
