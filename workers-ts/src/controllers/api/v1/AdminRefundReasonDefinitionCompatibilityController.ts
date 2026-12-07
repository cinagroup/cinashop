import type { Context, MiddlewareHandler } from "hono";
import type { AppVariables, Env } from "@/env";
import { AdminLegacyRefundReasonDefinitionService, assertLegacyRefundReasonDefinitionRequest } from "@/services/admin/AdminLegacyRefundReasonDefinitionService";
import { jsonOk } from "@/utils/json";

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
export const privateResponse: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
};
export async function reasons(c: C) {
  assertLegacyRefundReasonDefinitionRequest(new URL(c.req.url));
  return jsonOk(c, await new AdminLegacyRefundReasonDefinitionService(c.get("container")).reasons());
}
